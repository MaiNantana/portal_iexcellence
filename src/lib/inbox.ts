import { createHash } from "node:crypto";
import { Prisma, type NotifyGroup, type NotifyMessage } from "@prisma/client";
import { db } from "@/lib/db";
import { sendPush, withoutMuted } from "@/lib/push";
import type { Locale } from "@/i18n";

// The "ข้อความ" inbox (V9 handoff, section 02): one-way notifications, never a chat.
// Rooms: the person's own rooms ("me:task", "me:hr", "me:portal") and the notification groups they
// belong to. Group membership is worked out from the group's criteria on every read, so it always
// matches the member's current department / role / linked accounts.

// ─── Events ────────────────────────────────────────────────────────────────────

export type EventDef = { key: string; source: "hr" | "task"; th: string; en: string; ready: boolean };

/** What a group can subscribe to. `ready: false` = the source system doesn't send it yet. */
export const EVENTS: EventDef[] = [
  { key: "task.new", source: "task", th: "งานใหม่ / มอบหมายงาน", en: "New task / assigned", ready: true },
  { key: "task.status", source: "task", th: "สถานะงานเปลี่ยน", en: "Status changed", ready: true },
  { key: "task.done", source: "task", th: "งานเสร็จสิ้น", en: "Task done", ready: true },
  { key: "task.due", source: "task", th: "ใกล้ครบกำหนด", en: "Due soon", ready: true },
  { key: "task.overdue", source: "task", th: "งานเกินกำหนด", en: "Overdue", ready: false },
  { key: "task.summary", source: "task", th: "สรุปงานประจำวัน", en: "Daily task summary", ready: false },
  { key: "hr.check_in", source: "hr", th: "Check-in", en: "Check-in", ready: false },
  { key: "hr.check_out", source: "hr", th: "Check-out", en: "Check-out", ready: false },
  { key: "hr.late", source: "hr", th: "มาสาย", en: "Late", ready: false },
  { key: "hr.early", source: "hr", th: "ออกก่อนเวลา", en: "Left early", ready: false },
  { key: "hr.missing", source: "hr", th: "ไม่ลงเวลา", en: "No time record", ready: false },
  { key: "hr.leave", source: "hr", th: "การขอลา", en: "Leave request", ready: false },
  { key: "hr.ot", source: "hr", th: "การขอ OT", en: "OT request", ready: false },
  { key: "hr.summary", source: "hr", th: "สรุปการลงเวลาประจำวัน", en: "Daily attendance summary", ready: false },
];
const EVENT_KEYS = new Set(EVENTS.map((e) => e.key));
export const eventLabel = (key: string | null | undefined, locale: Locale) => {
  const e = EVENTS.find((x) => x.key === key);
  return e ? e[locale] : "";
};

// Personal-only Task events (not offered to groups): they concern one person.
const PERSONAL_EVENTS: Record<string, { th: string; en: string }> = {
  "task.comment": { th: "ความคิดเห็น", en: "Comment" },
  "task.approval": { th: "รออนุมัติ", en: "Approval" },
  "task.invite": { th: "คำเชิญ", en: "Invitation" },
};
export const anyEventLabel = (key: string | null | undefined, locale: Locale) =>
  eventLabel(key, locale) || (key && PERSONAL_EVENTS[key]?.[locale]) || "";

/** Task's notification emails, by subject (services/emailService.ts and the due reminder in Task's server). */
export function classifyTaskSubject(subject: string): string | null {
  const s = subject.trim();
  if (/^You've been assigned to /i.test(s)) return "task.new";
  if (/ mentioned you in /i.test(s) || / replied to your comment in /i.test(s)) return "task.comment";
  const status = s.match(/^Status updated to "(.*)" for /i);
  if (status) return /^(done|completed?|finished|เสร็จ|สำเร็จ|returned)/i.test(status[1].trim()) ? "task.done" : "task.status";
  if (/^Approval needed: /i.test(s)) return "task.approval";
  if (/ invited you to /i.test(s)) return "task.invite";
  if (/^Reminder: /i.test(s)) return "task.due";
  return null;
}

// ─── Group criteria ────────────────────────────────────────────────────────────

export type RuleField = "department" | "role" | "service";
export type GroupRule = { field: RuleField; values: string[] };
export const RULE_FIELDS: RuleField[] = ["department", "role", "service"];

export function parseRules(raw: unknown): GroupRule[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((raw) => {
      const r = (raw ?? {}) as { field?: unknown; values?: unknown };
      return { field: r.field, values: Array.isArray(r.values) ? r.values.map(String).filter(Boolean) : [] };
    })
    .filter((r): r is GroupRule => (RULE_FIELDS as unknown[]).includes(r.field) && r.values.length > 0);
}
export const parseIds = (raw: unknown): string[] => (Array.isArray(raw) ? raw.map(String).filter(Boolean) : []);
export const parseEvents = (raw: unknown): string[] => parseIds(raw).filter((k) => EVENT_KEYS.has(k));

export type OrgPerson = {
  userId: string;
  name: string;
  email: string;
  role: "ADMIN" | "EMPLOYEE";
  department: string | null;
  hr: boolean;
  task: boolean;
};

/** Everyone in the company, with what the criteria look at. */
export async function orgPeople(orgId: string): Promise<OrgPerson[]> {
  const [members, links] = await Promise.all([
    db.membership.findMany({ where: { orgId }, include: { user: { select: { name: true, email: true } } }, orderBy: { createdAt: "asc" } }),
    db.accountLink.findMany({ where: { orgId }, select: { userId: true, system: true } }),
  ]);
  const hr = new Set(links.filter((l) => l.system === "HR").map((l) => l.userId));
  const task = new Set(links.filter((l) => l.system === "TASK").map((l) => l.userId));
  return members.map((m) => ({
    userId: m.userId,
    name: m.user.name || m.user.email,
    email: m.user.email,
    role: m.role,
    department: m.department,
    hr: hr.has(m.userId),
    task: task.has(m.userId),
  }));
}

function matchesRule(p: OrgPerson, r: GroupRule) {
  if (r.field === "department") return !!p.department && r.values.includes(p.department);
  if (r.field === "role") return r.values.includes(p.role);
  return r.values.some((v) => (v === "hr" && p.hr) || (v === "task" && p.task));
}

/** Members of a group: people matching the criteria (AND / OR between them), plus the ones added by hand. */
export function resolveMembers(people: OrgPerson[], g: { logic: string; rules: unknown; userIds: unknown }): OrgPerson[] {
  const rules = parseRules(g.rules);
  const byHand = new Set(parseIds(g.userIds));
  return people.filter((p) => {
    if (byHand.has(p.userId)) return true;
    if (!rules.length) return false;
    return g.logic === "and" ? rules.every((r) => matchesRule(p, r)) : rules.some((r) => matchesRule(p, r));
  });
}

// ─── Rooms ─────────────────────────────────────────────────────────────────────

export const PERSONAL_ROOMS = ["me:task", "me:hr", "me:portal"] as const;
const SOURCE_OF: Record<string, string> = { "me:task": "task", "me:hr": "hr", "me:portal": "portal" };
export const roomSource = (room: string) => SOURCE_OF[room];

export type Room = {
  id: string;
  kind: "personal" | "group";
  name: string;
  source: string;
  group?: NotifyGroup;
  memberCount?: number;
  last?: NotifyMessage;
  unread: number;
  pinned: boolean;
  muted: boolean;
};

/** Task messages in a group are shown only to members with a linked Task account (the source's own access). */
const groupMessageWhere = (person: OrgPerson | undefined): Prisma.NotifyMessageWhereInput =>
  person?.task ? {} : { source: { not: "task" } };

/** The rooms a member can open, newest first, pinned rooms on top. */
export async function listRooms(orgId: string, userId: string, locale: Locale): Promise<Room[]> {
  const [people, groups, prefs] = await Promise.all([
    orgPeople(orgId),
    db.notifyGroup.findMany({ where: { orgId, active: true } }),
    db.notifyRoomPref.findMany({ where: { orgId, userId } }),
  ]);
  const me = people.find((p) => p.userId === userId);
  const pref = new Map(prefs.map((p) => [p.room, p]));
  const rooms: Room[] = [];

  for (const room of PERSONAL_ROOMS) {
    const source = SOURCE_OF[room];
    const where = { orgId, userId, groupId: null, source };
    const last = await db.notifyMessage.findFirst({ where, orderBy: { createdAt: "desc" } });
    if (!last) continue; // an empty personal room isn't worth a row
    const p = pref.get(room);
    const unread = await db.notifyMessage.count({ where: { ...where, ...(p?.lastReadAt ? { createdAt: { gt: p.lastReadAt } } : {}) } });
    rooms.push({ id: room, kind: "personal", name: PERSONAL_NAMES[room][locale], source, last, unread, pinned: !!p?.pinned, muted: !!p?.muted });
  }

  for (const g of groups) {
    const members = resolveMembers(people, g);
    if (!members.some((m) => m.userId === userId)) continue;
    const where = { orgId, groupId: g.id, ...groupMessageWhere(me) };
    const p = pref.get(g.id);
    const [last, unread] = await Promise.all([
      db.notifyMessage.findFirst({ where, orderBy: { createdAt: "desc" } }),
      db.notifyMessage.count({ where: { ...where, byUserId: { not: userId }, ...(p?.lastReadAt ? { createdAt: { gt: p.lastReadAt } } : {}) } }),
    ]);
    rooms.push({ id: g.id, kind: "group", name: g.name, source: "group", group: g, memberCount: members.length, last: last ?? undefined, unread, pinned: !!p?.pinned, muted: !!p?.muted });
  }

  const time = (r: Room) => r.last?.createdAt.getTime() ?? r.group?.createdAt.getTime() ?? 0;
  return rooms.sort((a, b) => Number(b.pinned) - Number(a.pinned) || time(b) - time(a));
}

export const PERSONAL_NAMES: Record<string, Record<Locale, string>> = {
  "me:task": { th: "TaskExcellence", en: "TaskExcellence" },
  "me:hr": { th: "iExcellence HR", en: "iExcellence HR" },
  "me:portal": { th: "Portal", en: "Portal" },
};

/** Unread count for the bottom-menu badge (muted rooms don't count). */
export async function unreadTotal(orgId: string, userId: string, locale: Locale) {
  const rooms = await listRooms(orgId, userId, locale);
  return rooms.filter((r) => !r.muted).reduce((n, r) => n + r.unread, 0);
}

/** One room the member may open, with its messages (oldest first), or null. */
export async function openRoom(orgId: string, userId: string, roomId: string, locale: Locale) {
  const rooms = await listRooms(orgId, userId, locale);
  let room = rooms.find((r) => r.id === roomId);
  if (!room && SOURCE_OF[roomId]) {
    room = { id: roomId, kind: "personal", name: PERSONAL_NAMES[roomId][locale], source: SOURCE_OF[roomId], unread: 0, pinned: false, muted: false };
  }
  if (!room) return null;
  const people = room.kind === "group" ? await orgPeople(orgId) : [];
  const me = people.find((p) => p.userId === userId);
  const where: Prisma.NotifyMessageWhereInput = room.kind === "group"
    ? { orgId, groupId: room.id, ...groupMessageWhere(me) }
    : { orgId, userId, groupId: null, source: room.source };
  const recent = await db.notifyMessage.findMany({ where, orderBy: { createdAt: "desc" }, take: 200 });
  return { room, messages: recent.reverse() };
}

export async function markRead(orgId: string, userId: string, room: string) {
  const now = new Date();
  await db.notifyRoomPref.upsert({
    where: { orgId_userId_room: { orgId, userId, room } },
    create: { orgId, userId, room, lastReadAt: now },
    update: { lastReadAt: now },
  });
}

// ─── Incoming events ───────────────────────────────────────────────────────────

const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 48);

/** Insert, ignoring a duplicate dedupe key (a retry, or the same event already posted). */
async function insertOnce(data: Prisma.NotifyMessageUncheckedCreateInput) {
  try {
    await db.notifyMessage.create({ data });
    return true;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return false;
    throw err;
  }
}

/**
 * A Task notification email (POST /api/inbox/task): one personal message per recipient who is a
 * Portal member, under the company they used last; and for group events, one message in every
 * active group of that company subscribed to the event. Task emails the same event to several people
 * one by one, so group messages are de-duplicated on (event, text, link) within 10 minutes.
 */
export async function ingestTaskEmail(input: { to: string[]; subject: string; url?: string; key: string }) {
  const event = classifyTaskSubject(input.subject);
  const emails = [...new Set(input.to.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const users = await db.user.findMany({
    where: { email: { in: emails } },
    select: { id: true, lastOrgId: true, memberships: { select: { orgId: true }, orderBy: { createdAt: "asc" } } },
  });
  const text = input.subject.trim().slice(0, 2000);
  const url = input.url && /^https:\/\//.test(input.url) ? input.url.slice(0, 1900) : null;
  const orgs = new Set<string>();
  const pushTo = new Map<string, string[]>(); // org → people whose own Task room got a new message
  let personal = 0;
  for (const u of users) {
    const orgId = u.memberships.find((m) => m.orgId === u.lastOrgId)?.orgId ?? u.memberships[0]?.orgId;
    if (!orgId) continue;
    orgs.add(orgId);
    if (await insertOnce({ orgId, userId: u.id, source: "task", event, text, url, dedupeKey: sha(`p:${input.key}:${u.id}`) })) {
      personal++;
      pushTo.set(orgId, [...(pushTo.get(orgId) ?? []), u.id]);
    }
  }
  for (const [orgId, ids] of pushTo) await pushRoom(orgId, "me:task", PERSONAL_NAMES["me:task"].th, ids, text);

  let grouped = 0;
  if (event && EVENTS.some((e) => e.key === event && e.ready)) {
    const bucket = Math.floor(Date.now() / 600_000);
    for (const orgId of orgs) {
      const groups = await db.notifyGroup.findMany({ where: { orgId, active: true } });
      for (const g of groups) {
        if (!parseEvents(g.events).includes(event)) continue;
        if (await insertOnce({ orgId, groupId: g.id, source: "task", event, text, url, dedupeKey: sha(`g:${g.id}:${event}:${text}:${url}:${bucket}`) })) {
          grouped++;
          // Task messages in a group are only for members with a Task account (see groupMessageWhere).
          const members = resolveMembers(await orgPeople(orgId), g).filter((m) => m.task).map((m) => m.userId);
          await pushRoom(orgId, g.id, g.name, members, text);
        }
      }
    }
  }
  return { event, personal, grouped };
}

/**
 * Web Push for a new message in a room: to these people minus the ones who muted the room.
 * Taps open the room. Never throws; a push problem must not lose the message itself.
 */
export async function pushRoom(orgId: string, room: string, roomName: string, userIds: string[], text: string, exceptUserId?: string) {
  try {
    const ids = await withoutMuted(orgId, room, userIds.filter((u) => u !== exceptUserId));
    if (!ids.length) return;
    const org = await db.org.findUnique({ where: { id: orgId }, select: { slug: true, name: true } });
    if (!org) return;
    await sendPush(ids, { title: `${roomName} · ${org.name}`, body: text, url: `/${org.slug}/inbox/${encodeURIComponent(room)}`, tag: `${orgId}:${room}` });
  } catch (err) {
    console.warn("[push] room push failed:", (err as Error).message);
  }
}
