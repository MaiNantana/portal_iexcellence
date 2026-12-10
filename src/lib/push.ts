import webpush from "web-push";
import { db } from "@/lib/db";

// Web Push for the "ข้อความ" inbox: a notification on the person's phone / computer even when the
// Portal isn't open (public/sw.js shows it). Off until VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY are in .env:
// on the server deploy/deploy.ps1 creates the pair on the first deploy and keeps it after that.
// The message stays in the inbox either way; push is only the heads-up.

export function pushPublicKey() {
  return process.env.VAPID_PUBLIC_KEY?.trim() || "";
}

let configured: boolean | null = null;
export function pushConfigured() {
  if (configured !== null) return configured;
  const pub = pushPublicKey();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!pub || !priv) return (configured = false);
  webpush.setVapidDetails(process.env.VAPID_SUBJECT?.trim() || "mailto:noreply@iexcellence.cloud", pub, priv);
  return (configured = true);
}

export type PushPayload = {
  title: string;
  body: string;
  /** Opened when the notification is tapped (same-site path). */
  url: string;
  /** Notifications with the same tag replace each other (one per room). */
  tag?: string;
};

/** Send to every device of these people. Never throws; expired devices are removed. */
export async function sendPush(userIds: string[], payload: PushPayload) {
  if (!pushConfigured() || !userIds.length) return;
  const subs = await db.pushSubscription.findMany({ where: { userId: { in: [...new Set(userIds)] } } });
  const body = JSON.stringify({
    title: payload.title.slice(0, 120),
    body: payload.body.slice(0, 300),
    url: payload.url,
    tag: payload.tag,
  });
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 24 * 3600, urgency: "normal" });
        await db.pushSubscription.update({ where: { id: s.id }, data: { lastSentAt: new Date() } }).catch(() => {});
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        // 404 / 410: the browser dropped the subscription (uninstalled, permission revoked).
        if (status === 404 || status === 410) await db.pushSubscription.delete({ where: { id: s.id } }).catch(() => {});
        else console.warn(`[push] send failed (${status ?? "?"}):`, (err as Error).message);
      }
    }),
  );
}

/** People who muted this room don't get a push (the message still lands in their inbox). */
export async function withoutMuted(orgId: string, room: string, userIds: string[]) {
  if (!userIds.length) return [];
  const muted = await db.notifyRoomPref.findMany({ where: { orgId, room, muted: true, userId: { in: userIds } }, select: { userId: true } });
  const off = new Set(muted.map((m) => m.userId));
  return userIds.filter((u) => !off.has(u));
}
