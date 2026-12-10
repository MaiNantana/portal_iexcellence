import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ingestTaskEmail } from "@/lib/inbox";
import { fromThisServer } from "@/lib/local-call";

/**
 * POST /api/inbox/task: Task hands every notification email it sends to the Portal "ข้อความ" inbox.
 *
 *   Idempotency-Key: <one value per email; reuse it on retry>
 *   { "to": ["a@acme.com"], "subject": "Status updated to \"Done\" for \"…\"", "url": "https://…" }
 *
 * Unlike /api/notify (LINE / Telegram / Discord) this needs no opt-in: the inbox is inside the Portal.
 * Recipients without a Portal account are skipped. Same-server calls only, like /api/notify.
 */
const Body = z.object({
  to: z.union([z.string(), z.array(z.string())]).transform((v) => (Array.isArray(v) ? v : [v])),
  subject: z.string().trim().min(1).max(2000),
  url: z.string().trim().max(1900).optional(),
});

export async function POST(req: Request) {
  const refused = await fromThisServer(req);
  if (refused) return refused;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "validation", message: parsed.error.message }, { status: 400 });
  if (!parsed.data.to.length || parsed.data.to.length > 500) return Response.json({ error: "validation", message: "to: 1–500 emails" }, { status: 400 });
  const key = req.headers.get("idempotency-key")?.trim().slice(0, 120) || randomUUID();
  try {
    return Response.json(await ingestTaskEmail({ ...parsed.data, key }));
  } catch (err) {
    console.error("[inbox] task ingest failed:", err);
    return Response.json({ error: "internal" }, { status: 500 });
  }
}
