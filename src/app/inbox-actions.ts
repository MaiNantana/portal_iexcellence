"use server";

// "ข้อความ" inbox and notification groups (V9 handoff, section 02). Every action re-checks the
// member / admin of the company named by the slug, like the rest of the tenant actions.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/app/actions";
import { orgPath, requireAdmin, requireMember, slugFrom } from "@/lib/context";
import { db } from "@/lib/db";
import { EVENTS, PERSONAL_ROOMS, RULE_FIELDS, listRooms, markRead, orgPeople, parseRules, pushRoom, resolveMembers } from "@/lib/inbox";
import { defineText } from "@/i18n";
import { getLocale, localePath } from "@/i18n/server";

const TEXT = defineText({
  th: {
    name: "กรุณาตั้งชื่อกลุ่ม (ไม่เกิน 80 ตัวอักษร)",
    noMembers: "กลุ่มต้องมีสมาชิกอย่างน้อย 1 คน: เพิ่มเงื่อนไขหรือเพิ่มรายบุคคล",
    nothing: "เลือกข้อมูลที่ต้องการแจ้งเตือน หรือเปิดให้ผู้ดูแลส่งประกาศได้",
    noGroup: "ไม่พบกลุ่ม หรือกลุ่มนี้ไม่ได้เปิดให้ส่งประกาศ",
    text: "กรุณาพิมพ์ข้อความ (ไม่เกิน 2,000 ตัวอักษร)",
    sent: (n: number) => `ส่งข้อความถึง ${n} คนแล้ว`,
  },
  en: {
    name: "Give the group a name (up to 80 characters)",
    noMembers: "A group needs at least one member: add a criterion or a person",
    nothing: "Pick what to notify, or let admins post announcements",
    noGroup: "Group not found, or it doesn't allow announcements",
    text: "Type a message (up to 2,000 characters)",
    sent: (n: number) => `Sent to ${n} people`,
  },
});
const text = async () => TEXT[await getLocale()];

const groupInput = z.object({
  name: z.string().trim().min(1).max(80),
  logic: z.enum(["and", "or"]),
  active: z.boolean(),
  manualSend: z.boolean(),
  rules: z.array(z.object({ field: z.enum(RULE_FIELDS as [string, ...string[]]), values: z.array(z.string().max(60)).max(200) })).max(10),
  userIds: z.array(z.string().max(40)).max(2000),
  events: z.array(z.string()).max(40),
});

const jsonField = (form: FormData, key: string) => {
  try { return JSON.parse(String(form.get(key) ?? "[]")); } catch { return []; }
};

export async function saveGroup(_: FormState, form: FormData): Promise<FormState> {
  const slug = slugFrom(form);
  const admin = await requireAdmin(slug);
  const t = await text();
  const id = String(form.get("id") ?? "");
  const parsed = groupInput.safeParse({
    name: form.get("name"),
    logic: form.get("logic") === "and" ? "and" : "or",
    active: form.get("active") === "on",
    manualSend: form.get("manualSend") === "on",
    rules: jsonField(form, "rules"),
    userIds: jsonField(form, "userIds"),
    events: form.getAll("events").map(String),
  });
  if (!parsed.success) return { error: t.name };
  const people = await orgPeople(admin.orgId);
  const known = new Set(people.map((p) => p.userId));
  const data = {
    name: parsed.data.name,
    logic: parsed.data.logic,
    active: parsed.data.active,
    manualSend: parsed.data.manualSend,
    rules: parseRules(parsed.data.rules),
    userIds: [...new Set(parsed.data.userIds.filter((u) => known.has(u)))],
    events: parsed.data.events.filter((k) => EVENTS.some((e) => e.key === k && e.ready)),
  };
  if (!resolveMembers(people, data).length) return { error: t.noMembers };
  if (!data.events.length && !data.manualSend) return { error: t.nothing };

  if (id) {
    const done = await db.notifyGroup.updateMany({ where: { id, orgId: admin.orgId }, data });
    if (!done.count) return { error: t.noGroup };
  } else {
    await db.notifyGroup.create({ data: { ...data, orgId: admin.orgId, createdByEmail: admin.user.email } });
  }
  revalidatePath("/", "layout");
  redirect(await localePath(orgPath(slug, "/inbox/groups")));
}

export async function deleteGroup(slug: string, id: string) {
  const admin = await requireAdmin(slug);
  await db.notifyGroup.deleteMany({ where: { id, orgId: admin.orgId } });
  revalidatePath("/", "layout");
  redirect(await localePath(orgPath(slug, "/inbox/groups")));
}

/** An announcement into a group that allows them (the send page, or the room's compose box). */
export async function sendAnnouncement(_: FormState, form: FormData): Promise<FormState> {
  const admin = await requireAdmin(slugFrom(form));
  const t = await text();
  const groupId = String(form.get("group") ?? "");
  const body = String(form.get("text") ?? "").trim();
  if (!body || body.length > 2000) return { error: t.text };
  const group = await db.notifyGroup.findFirst({ where: { id: groupId, orgId: admin.orgId, active: true, manualSend: true } });
  if (!group) return { error: t.noGroup };
  const members = resolveMembers(await orgPeople(admin.orgId), group);
  await db.notifyMessage.create({
    data: {
      orgId: admin.orgId,
      groupId: group.id,
      source: "portal",
      text: body,
      byUserId: admin.userId,
      byName: admin.user.name || admin.user.email,
      recipientCount: members.length,
    },
  });
  // The sender has read their own message.
  await markRead(admin.orgId, admin.userId, group.id);
  await pushRoom(admin.orgId, group.id, group.name, members.map((m) => m.userId), body, admin.userId);
  revalidatePath("/", "layout");
  return { ok: t.sent(members.length) };
}

/** Pin a room to the top of the list, or mute it (left out of the bottom-menu count). */
export async function toggleRoomPref(slug: string, room: string, key: "pinned" | "muted") {
  const member = await requireMember(slug);
  if (key !== "pinned" && key !== "muted") return;
  const rooms = await listRooms(member.orgId, member.userId, await getLocale());
  if (!rooms.some((r) => r.id === room) && !(PERSONAL_ROOMS as readonly string[]).includes(room)) return;
  const where = { orgId_userId_room: { orgId: member.orgId, userId: member.userId, room } };
  const current = await db.notifyRoomPref.findUnique({ where });
  const value = !current?.[key];
  await db.notifyRoomPref.upsert({ where, create: { orgId: member.orgId, userId: member.userId, room, [key]: value }, update: { [key]: value } });
  revalidatePath("/", "layout");
}

/** Admins pin up to 3 messages per group; they show at the top of the room. */
export async function togglePinMessage(slug: string, messageId: string) {
  const admin = await requireAdmin(slug);
  const msg = await db.notifyMessage.findFirst({ where: { id: messageId, orgId: admin.orgId, groupId: { not: null } } });
  if (!msg) return;
  // The room hides the pin button once 3 are pinned; this guards a stale page.
  if (!msg.pinned && (await db.notifyMessage.count({ where: { orgId: admin.orgId, groupId: msg.groupId, pinned: true } })) >= 3) return;
  await db.notifyMessage.update({ where: { id: msg.id }, data: { pinned: !msg.pinned } });
  revalidatePath("/", "layout");
}

export async function markAllRead(slug: string) {
  const member = await requireMember(slug);
  const rooms = await listRooms(member.orgId, member.userId, await getLocale());
  for (const r of rooms) if (r.unread) await markRead(member.orgId, member.userId, r.id);
  revalidatePath("/", "layout");
}
