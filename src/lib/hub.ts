// Client for the Notification Hub (LINE / Telegram). Server-side only: HUB_API_KEY must never reach the browser.
// API reference: NOTIFICATION-HUB × Portal handoff (2026-11-30). Production Hub runs on the same server at
// http://127.0.0.1:4100; /v1 is not reachable through the public notify.iexcellence.cloud host.
// LINE is only ever sent through the company's OWN LINE OA (lib/line-oa.ts); the Hub's shared OA is not used.

export type HubChannel = "line" | "telegram";
export const HUB_CHANNELS: HubChannel[] = ["line", "telegram"];
export type HubChannelStatus = "connected" | "blocked" | "not_linked";
export type HubRecipientStatus = "sent" | "not_linked" | "blocked" | "failed";

export type HubUserChannels = {
  userId: string;
  primary: HubChannel | null;
  /** `oa` (LINE only): Basic ID of the LINE OA the link was made through. */
  channels: Partial<Record<string, { status: HubChannelStatus; linkedAt?: string; oa?: string | null }>>;
};

export type HubLinkKey = { key: string; liffUrl?: string; telegramUrl?: string; expiresAt: string };
export type HubRecipient = { user: string; status: HubRecipientStatus; channel?: HubChannel; error?: string };

export class HubError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function hubConfigured() {
  return Boolean(process.env.HUB_BASE_URL && process.env.HUB_API_KEY);
}

/** Hub `company` is a slug of A-Z a-z 0-9 _ - (1–64); Portal slugs already fit. */
function company(slug: string) {
  return slug.slice(0, 64);
}

async function hub<T>(method: string, path: string, body?: unknown, opts: { timeoutMs?: number; idempotencyKey?: string } = {}): Promise<{ status: number; data: T }> {
  const base = process.env.HUB_BASE_URL;
  const key = process.env.HUB_API_KEY;
  if (!base || !key) throw new HubError(0, "not_configured", "HUB_BASE_URL / HUB_API_KEY are not set");
  const res = await fetch(`${base.replace(/\/+$/, "")}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(opts.idempotencyKey ? { "Idempotency-Key": opts.idempotencyKey } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; message?: string };
  if (!res.ok) throw new HubError(res.status, data?.error ?? "http_error", data?.message ?? `Hub ${method} ${path} → ${res.status}`);
  return { status: res.status, data };
}

/** API #1: one-time key (15 min) to link LINE or Telegram. Each key links one channel. */
export async function createLinkKey(org: { slug: string; name: string }, user: { id: string; email: string }) {
  const { data } = await hub<HubLinkKey>("POST", "/v1/link-keys", {
    company: company(org.slug),
    companyName: org.name.slice(0, 100),
    userId: user.id,
    email: user.email,
  });
  return data;
}

/**
 * LINE opens links in its own in-app browser, which has none of the user's sign-ins (Task then shows
 * its login, and Google sign-in is blocked there). `openExternalBrowser=1` is LINE's switch to open
 * the link in the phone's normal browser instead; Telegram ignores it. Only our own hosts get it, so
 * outside links (signed file URLs etc.) are left exactly as they are.
 */
const OWN_HOST = /(^|\.)iexcellence\.(cloud|net)$/i;
export function openLinksInExternalBrowser(text: string) {
  return text.replace(/https?:\/\/[^\s<>"']+/g, (raw) => {
    const trail = raw.match(/[).,!?;:]+$/)?.[0] ?? ""; // sentence punctuation after the link
    const link = trail ? raw.slice(0, -trail.length) : raw;
    let url: URL;
    try {
      url = new URL(link);
    } catch {
      return raw;
    }
    if (!OWN_HOST.test(url.hostname) || url.searchParams.has("openExternalBrowser")) return raw;
    url.searchParams.set("openExternalBrowser", "1");
    return url.toString() + trail;
  });
}

/**
 * A LINE card from one of the Hub's templates ("ส่งการ์ด LINE ตามโปรแกรมและแม่แบบ", 2026-11-25):
 * hr/leave_pending, hr/attendance_success, task/task_assigned. `data` holds the template's fields plus
 * optional `title` and `action: { url, label? }`. Telegram gets the same content as text from the Hub.
 * Task sends `app: "task"` with no template: { title, taskName, action }.
 */
export type HubCard = { app: string; template?: string; data: Record<string, unknown> };

function cardData(data: Record<string, unknown>) {
  const action = data.action as { url?: unknown; label?: unknown } | undefined;
  if (!action || typeof action.url !== "string") return data;
  return { ...data, action: { ...action, url: openLinksInExternalBrowser(action.url) } };
}

type HubContent = { app?: string; template?: string; data: Record<string, unknown> };

/**
 * Sends the card, and `text` as plain text if the Hub refuses it (422 unknown_template / 400 validation),
 * so a new or mistyped card never loses the message. A Task card without a template that is refused is
 * tried once more as task/task_assigned. Each variant gets its own idempotency key.
 */
async function withCardFallback<T>(text: string, idempotencyKey: string, card: HubCard | undefined, send: (content: HubContent, key: string) => Promise<T>) {
  const plain: HubContent = { data: { text: openLinksInExternalBrowser(text).slice(0, 4900) } };
  if (!card) return send(plain, idempotencyKey);
  const first: HubContent = { app: card.app, ...(card.template ? { template: card.template } : {}), data: cardData(card.data) };
  const variants = [{ content: first, key: idempotencyKey }];
  if (card.app === "task" && !card.template) variants.push({ content: { ...first, template: "task_assigned" }, key: `${idempotencyKey}:tpl` });
  for (const v of variants) {
    try {
      return await send(v.content, v.key);
    } catch (err) {
      if (!(err instanceof HubError && (err.status === 422 || err.status === 400))) throw err;
      console.warn(`[hub] card ${v.content.app}/${v.content.template ?? "(no template)"} refused (${err.code}: ${err.message})`);
    }
  }
  return send(plain, `${idempotencyKey}:text`);
}

/**
 * API #2: send to Portal users (1–1000 per call; larger lists are split here).
 * The Hub picks each person's channel. Retries must reuse the same idempotencyKey.
 * With `card` the Hub renders a LINE card; `text` is the fallback (see withCardFallback).
 */
export async function sendHubEvent(
  org: { slug: string; name: string },
  userIds: string[],
  text: string,
  idempotencyKey: string,
  ref?: string,
  card?: HubCard,
): Promise<HubRecipient[]> {
  return withCardFallback(text, idempotencyKey, card, (content, key) => sendHubEventOnce(org, userIds, key, ref, content));
}

async function sendHubEventOnce(
  org: { slug: string; name: string },
  userIds: string[],
  idempotencyKey: string,
  ref: string | undefined,
  content: HubContent,
) {
  const recipients: HubRecipient[] = [];
  for (let i = 0; i < userIds.length; i += 1000) {
    const chunk = userIds.slice(i, i + 1000);
    const { data } = await hub<{ messageId: string; recipients: HubRecipient[] }>(
      "POST",
      "/v1/events",
      {
        company: company(org.slug),
        companyName: org.name.slice(0, 100),
        event: "common.announcement",
        to: { users: chunk },
        ...content,
        ...(ref ? { ref: ref.slice(0, 128) } : {}),
      },
      // Telegram sends ~25 messages/second, so a large list can take a while.
      { timeoutMs: 90_000, idempotencyKey: userIds.length > 1000 ? `${idempotencyKey}#${i / 1000}` : idempotencyKey },
    );
    recipients.push(...(data.recipients ?? []));
  }
  return recipients;
}

/** API #3: unlink one channel, or every channel when `channel` is omitted (member removed). */
export async function deactivateHubUser(orgSlug: string, userId: string, channel?: HubChannel) {
  const { data } = await hub<{ unlinked: boolean }>("POST", `/v1/users/${encodeURIComponent(userId)}/deactivate`, {
    company: company(orgSlug),
    ...(channel ? { channel } : {}),
  });
  return data.unlinked;
}

/** API #4: channel status of every linked member of a company (absent = not linked). */
export async function hubLinks(orgSlug: string) {
  const { data } = await hub<{ users: HubUserChannels[] }>("GET", `/v1/links?company=${encodeURIComponent(company(orgSlug))}`);
  return new Map((data.users ?? []).map((u) => [u.userId, u]));
}

/** API #5: one member's channels (every enabled channel is listed, unlinked ones as not_linked). */
export async function hubUserChannels(orgSlug: string, userId: string) {
  const { data } = await hub<HubUserChannels>("GET", `/v1/users/${encodeURIComponent(userId)}/channels?company=${encodeURIComponent(company(orgSlug))}`);
  return data;
}

/** API #6: choose which linked channel receives notifications. */
export async function setHubPrimary(orgSlug: string, userId: string, channel: HubChannel) {
  await hub("PUT", `/v1/users/${encodeURIComponent(userId)}/primary`, { company: company(orgSlug), channel });
}

// ---- A company's own LINE OA (Connection APIs) ----

export type HubConnectionStatus = "pending_webhook" | "active" | "invalid_token";
export type HubConnection = {
  connectionId: string;
  channel: string;
  channelId: string;
  basicId?: string;
  displayName?: string;
  liffId?: string | null;
  status: HubConnectionStatus;
  webhookUrl?: string;
  /** People / groups still linked through another OA. */
  migration?: { usersPending: number; groupsPending: number };
};

export async function hubConnections(orgSlug: string) {
  const { data } = await hub<{ connections: HubConnection[] }>("GET", `/v1/channel-connections?company=${encodeURIComponent(company(orgSlug))}`);
  return (data.connections ?? []).filter((c) => c.channel === "line");
}

type ConnectionSecrets = { channelSecret: string; channelAccessToken: string; liffId: string };

/** Hands the company's OA (token included) to the Hub; /v1/events for this company is then sent with it. */
export async function createHubConnection(org: { slug: string; name: string }, input: ConnectionSecrets & { channelId: string }) {
  const { data } = await hub<HubConnection>("POST", "/v1/channel-connections", {
    company: company(org.slug),
    companyName: org.name.slice(0, 100),
    channel: "line",
    ...input,
  });
  return data;
}

export async function updateHubConnection(org: { slug: string; name: string }, connectionId: string, input: ConnectionSecrets) {
  const { data } = await hub<HubConnection>("PUT", `/v1/channel-connections/${encodeURIComponent(connectionId)}`, {
    company: company(org.slug),
    companyName: org.name.slice(0, 100),
    ...input,
  });
  return data;
}

/** Removes the OA from the Hub: everyone and every group linked through it is unlinked. */
export async function deleteHubConnection(orgSlug: string, connectionId: string) {
  await hub("DELETE", `/v1/channel-connections/${encodeURIComponent(connectionId)}`, { company: company(orgSlug) });
}

// ---- LINE groups (G1–G4) ----

export type HubGroup = { groupRef: string; name: string; status: "active" | "left"; lineGroupName?: string; oa?: string | null };

/** G1: one-time key (24 h): invite the company's OA into the group, then type `/register <key>` there. */
export async function createGroupKey(org: { slug: string; name: string }, groupRef: string, name: string) {
  const { data } = await hub<{ key: string; groupRef: string; expiresAt: string }>("POST", "/v1/group-keys", {
    company: company(org.slug),
    companyName: org.name.slice(0, 100),
    groupRef,
    name: name.slice(0, 100),
  });
  return data;
}

/** G2: the company's registered groups. */
export async function hubGroups(orgSlug: string) {
  const { data } = await hub<{ groups: HubGroup[] }>("GET", `/v1/groups?company=${encodeURIComponent(company(orgSlug))}`);
  return data.groups ?? [];
}

/** G3: stop sending to a group (the OA stays in it). */
export async function unlinkHubGroup(orgSlug: string, groupRef: string) {
  const { data } = await hub<{ unlinked: boolean }>("POST", `/v1/groups/${encodeURIComponent(groupRef)}/unlink`, { company: company(orgSlug) });
  return data.unlinked;
}

/** G4: one message (text, or a card) into one LINE group (the Hub adds `[companyName]`). The same idempotencyKey = no duplicate. */
export async function sendHubGroup(org: { slug: string; name: string }, groupRef: string, text: string, idempotencyKey: string, card?: HubCard) {
  const { data } = await withCardFallback(text, idempotencyKey, card, (content, key) =>
    hub<{ groups?: { group: string; status: "sent" | "not_linked" | "left" | "failed"; error?: string }[] }>(
      "POST",
      "/v1/events",
      {
        company: company(org.slug),
        companyName: org.name.slice(0, 100),
        event: "common.announcement",
        to: { groups: [groupRef] },
        ...content,
      },
      { timeoutMs: 90_000, idempotencyKey: key },
    ),
  );
  const result = data.groups?.find((g) => g.group === groupRef);
  if (!result) throw new HubError(502, "no_result", "The Hub returned no result for the group");
  return result;
}
