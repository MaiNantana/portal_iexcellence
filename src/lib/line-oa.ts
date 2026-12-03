// A company's own LINE Official Account. LINE notifications (people and groups) are ONLY sent through it:
// a company without one has no LINE, and links made through the Hub's shared OA are treated as not linked.
// The admin enters Channel ID / secret / access token / LIFF ID; Portal keeps them (AES-GCM, lib/secrets.ts)
// and registers them with the Hub (/v1/channel-connections). Sends then name the company and the recipients,
// and the Hub sends with that company's token (/v1/events has no token field).

import { db } from "@/lib/db";
import {
  createHubConnection,
  deleteHubConnection,
  hubConfigured,
  hubConnections,
  hubLinks,
  HubError,
  sendHubEvent,
  setHubPrimary,
  updateHubConnection,
  type HubCard,
  type HubRecipient,
  type HubUserChannels,
} from "@/lib/hub";
import { decryptSecret, encryptSecret } from "@/lib/secrets";

export class LineOaError extends Error {
  constructor(public code: "invalid" | "bad_token" | "channel_mismatch" | "unreachable" | "hub_unreachable") {
    super(code);
  }
}

const LINE_API = "https://api.line.me";

async function line(path: string, token: string, init: RequestInit = {}) {
  try {
    return await fetch(`${LINE_API}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...init.headers },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new LineOaError("unreachable");
  }
}

/** Checks the token with LINE: it must work, and belong to the channel ID that was typed. */
async function verify(channelId: string, accessToken: string) {
  const info = await line("/v2/bot/info", accessToken);
  if (info.status === 401 || info.status === 403) throw new LineOaError("bad_token");
  if (!info.ok) throw new LineOaError("unreachable");
  const bot = (await info.json()) as { userId?: string; basicId?: string; displayName?: string };

  // Tells which channel issued the token. Older token kinds may not be accepted here; then only bot/info counts.
  try {
    const res = await fetch(`${LINE_API}/oauth2/v2.1/verify?access_token=${encodeURIComponent(accessToken)}`, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (res.ok) {
      const v = (await res.json()) as { client_id?: string };
      if (v.client_id && v.client_id !== channelId) throw new LineOaError("channel_mismatch");
    }
  } catch (err) {
    if (err instanceof LineOaError) throw err;
  }
  return bot;
}

/** Registers (or updates) the stored OA in the Hub and points the OA's webhook at the Hub. */
async function syncToHub(org: { id: string; slug: string; name: string }) {
  const row = await db.lineChannel.findUnique({ where: { orgId: org.id } });
  if (!row || !row.liffId || !hubConfigured()) return row;
  try {
    const accessToken = decryptSecret(row.accessTokenEnc);
    const secrets = { channelSecret: decryptSecret(row.channelSecretEnc), channelAccessToken: accessToken, liffId: row.liffId };
    const existing = (await hubConnections(org.slug))[0];
    let connection;
    if (existing && existing.channelId === row.channelId) {
      connection = await updateHubConnection(org, existing.connectionId, secrets);
    } else {
      // A company has one OA: changing to another channel removes the old one first.
      if (existing) await deleteHubConnection(org.slug, existing.connectionId);
      connection = await createHubConnection(org, { channelId: row.channelId, ...secrets });
    }
    const webhookUrl = connection.webhookUrl ?? row.hubWebhookUrl;
    let hubError: string | null = null;
    if (webhookUrl) {
      const set = await line("/v2/bot/channel/webhook/endpoint", accessToken, { method: "PUT", body: JSON.stringify({ endpoint: webhookUrl }) }).catch(() => null);
      if (!set?.ok) hubError = "webhook_not_set";
      // Same as the console's "Verify": the first signed event makes the connection active in the Hub.
      else await line("/v2/bot/channel/webhook/test", accessToken, { method: "POST", body: "{}" }).catch(() => null);
    }
    return await db.lineChannel.update({
      where: { id: row.id },
      data: {
        hubSyncedAt: new Date(),
        hubError,
        hubWebhookUrl: webhookUrl ?? null,
        hubConnectionId: connection.connectionId,
        ...(connection.basicId ? { basicId: connection.basicId.slice(0, 191) } : {}),
      },
    });
  } catch (err) {
    console.error(`[line-oa] Hub registration for ${org.slug} failed:`, err);
    const code = err instanceof HubError ? err.code : "hub_unreachable";
    return await db.lineChannel.update({ where: { id: row.id }, data: { hubSyncedAt: null, hubError: code.slice(0, 191) } });
  }
}

/** Saves (or replaces) the company's OA after LINE confirms the token, then registers it with the Hub. */
export async function saveLineChannel(
  org: { id: string; slug: string; name: string },
  input: { channelId: string; channelSecret: string; accessToken: string; liffId: string },
  email: string,
) {
  const channelId = input.channelId.trim();
  const channelSecret = input.channelSecret.trim();
  const accessToken = input.accessToken.trim();
  const liffId = input.liffId.trim();
  if (
    !/^\d{6,20}$/.test(channelId) ||
    !/^[0-9a-f]{32}$/i.test(channelSecret) ||
    accessToken.length < 40 ||
    accessToken.length > 1000 ||
    /\s/.test(accessToken) ||
    !/^\d{6,20}-[A-Za-z0-9]{6,16}$/.test(liffId)
  ) {
    throw new LineOaError("invalid");
  }
  const bot = await verify(channelId, accessToken);
  const data = {
    channelId,
    channelSecretEnc: encryptSecret(channelSecret),
    accessTokenEnc: encryptSecret(accessToken),
    liffId,
    botName: bot.displayName?.slice(0, 191) ?? null,
    basicId: bot.basicId?.slice(0, 191) ?? null,
    botUserId: bot.userId?.slice(0, 191) ?? null,
    hubSyncedAt: null,
    hubError: null,
    createdByEmail: email,
  };
  await db.lineChannel.upsert({ where: { orgId: org.id }, create: { orgId: org.id, ...data }, update: data });
  return syncToHub(org);
}

/** "Register with the Hub again" after the Hub refused or was unreachable. */
export const resyncLineChannel = syncToHub;

/**
 * Removes the company's OA; the company then has no LINE. The Hub is asked first: if it can't remove the OA
 * it would keep sending with that token, so the stored OA stays and the admin can try again.
 */
export async function removeLineChannel(org: { id: string; slug: string }) {
  if (hubConfigured()) {
    try {
      for (const c of await hubConnections(org.slug)) await deleteHubConnection(org.slug, c.connectionId);
    } catch (err) {
      console.error(`[line-oa] Hub removal for ${org.slug} failed:`, err);
      throw new LineOaError("hub_unreachable");
    }
  }
  await db.lineChannel.deleteMany({ where: { orgId: org.id } });
}

/** What pages show (never the secret or the token). `ready`: registered with the Hub, so people can link. */
export async function lineChannelSummary(orgId: string) {
  const row = await db.lineChannel.findUnique({ where: { orgId } });
  if (!row) return null;
  const { channelId, liffId, botName, basicId, hubSyncedAt, hubError, hubWebhookUrl } = row;
  const ready = Boolean(hubSyncedAt && liffId && basicId);
  return { channelId, liffId, basicId, hubSyncedAt, hubError, hubWebhookUrl, ready, name: botName ?? basicId ?? "LINE OA" };
}

export type LineOa = Awaited<ReturnType<typeof lineChannelSummary>>;

/** Was this link / group made through the company's own OA? */
export function isCompanyOa(oa: LineOa, linkOa: string | null | undefined) {
  return Boolean(oa?.ready && linkOa && oa.basicId!.toLowerCase() === linkOa.toLowerCase());
}

/** A LINE link made through any other OA counts as not linked. `stale` = such an old link exists. */
export function ownLineOnly(oa: LineOa, user: HubUserChannels): HubUserChannels & { stale: boolean } {
  const link = user.channels?.line;
  if (!link || link.status === "not_linked" || isCompanyOa(oa, link.oa)) return { ...user, stale: false };
  return {
    ...user,
    primary: user.primary === "line" ? null : user.primary,
    channels: { ...user.channels, line: { status: "not_linked" } },
    stale: true,
  };
}

/**
 * Hub send that never goes out through another OA than the company's. The Hub picks the channel per person,
 * so people still linked to the shared LINE OA are handled here: with Telegram connected, Telegram is made
 * their main channel; otherwise they are left out and reported as not_linked.
 */
export async function sendToMembers(
  org: { id: string; slug: string; name: string },
  userIds: string[],
  text: string,
  idempotencyKey: string,
  ref?: string,
  card?: HubCard,
): Promise<HubRecipient[]> {
  const [oa, links] = await Promise.all([lineChannelSummary(org.id), hubLinks(org.slug)]);
  const send: string[] = [];
  const skipped: HubRecipient[] = [];
  for (const id of userIds) {
    const user = links.get(id);
    if (!user || !ownLineOnly(oa, user).stale) {
      send.push(id);
    } else if (user.channels.telegram?.status === "connected") {
      if (user.primary !== "telegram") await setHubPrimary(org.slug, id, "telegram");
      send.push(id);
    } else {
      skipped.push({ user: id, status: "not_linked" });
    }
  }
  return [...(send.length ? await sendHubEvent(org, send, text, idempotencyKey, ref, card) : []), ...skipped];
}
