import { z } from "zod";
import { auth } from "@/auth";
import { db } from "@/lib/db";

/**
 * Web Push subscription of the signed-in person's current browser (the "ข้อความ" page's
 * "เปิดการแจ้งเตือนบนเครื่องนี้" switch). POST saves it, DELETE removes it.
 * While acting as someone (สวมรอย) nothing is saved: the device belongs to the superadmin.
 */
const Sub = z.object({
  endpoint: z.string().url().startsWith("https://").max(700),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

async function me() {
  const session = await auth();
  if (!session?.user?.id || session.realUserId) return null;
  return session.user.id;
}

export async function POST(req: Request) {
  const userId = await me();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Sub.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "validation" }, { status: 400 });
  const { endpoint, keys } = parsed.data;
  const userAgent = req.headers.get("user-agent")?.slice(0, 300) ?? null;
  // One browser = one endpoint; signing in as someone else on it moves the subscription to them.
  await db.pushSubscription.upsert({
    where: { endpoint },
    create: { userId, endpoint, p256dh: keys.p256dh, auth: keys.auth, userAgent },
    update: { userId, p256dh: keys.p256dh, auth: keys.auth, userAgent },
  });
  return Response.json({ ok: true });
}

export async function DELETE(req: Request) {
  const userId = await me();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { endpoint?: string } | null;
  if (body?.endpoint) await db.pushSubscription.deleteMany({ where: { endpoint: body.endpoint, userId } });
  return Response.json({ ok: true });
}
