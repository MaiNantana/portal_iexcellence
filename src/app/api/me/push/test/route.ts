import { auth } from "@/auth";
import { pushConfigured, sendPush } from "@/lib/push";

/** "ทดสอบ" on the push switch: a notification to the signed-in person's own devices. */
export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id || session.realUserId) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!pushConfigured()) return Response.json({ error: "not_configured" }, { status: 503 });
  const th = (await req.json().catch(() => ({})))?.lang !== "en";
  await sendPush([session.user.id], {
    title: "iExcellence Portal",
    body: th ? "การแจ้งเตือนบนเครื่องนี้ใช้งานได้แล้ว" : "Notifications on this device are working",
    url: "/",
    tag: "push-test",
  });
  return Response.json({ ok: true });
}
