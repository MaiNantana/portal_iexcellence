import { createHash } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { sendToGroups } from "@/lib/groups";
import { fromThisServer } from "@/lib/local-call";
import { cardError, toCard } from "@/lib/notify-card";

/**
 * POST /api/notify/groups/send { "email": "a@acme.com", "org": "acme", "groupIds": ["lg_…", "dsc_…"], "text": "…" }
 * Task's Automation "Send to group" (LINE group or Discord channel). `email` is who triggered it: they
 * must be a member of `org`, and only that company's groups are sent to. Same-server calls only.
 * Optional header Idempotency-Key (same key = no duplicate).
 * Optional LINE card, as on /api/notify: { "app": "task", "data": { "title", "taskName", "action": { "label", "url" } } }.
 * `text` is still required: Discord gets it, and LINE falls back to it if the Hub refuses the card.
 *
 *   { groups: [{ group: "lg_…" | "dsc_…", channel: "line" | "discord", status: "sent" | "left" | "not_found" | "failed" }] }
 */
const Body = z.object({
  email: z.string().trim().toLowerCase().min(3).max(254),
  org: z.string().trim().min(1).max(64),
  groupIds: z.array(z.string().trim().min(1).max(128)).min(1).max(20),
  text: z.string().trim().min(1).max(4900),
  ref: z.string().trim().max(128).optional(),
  app: z.string().trim().regex(/^[a-z0-9_-]{1,32}$/).optional(),
  template: z.string().trim().regex(/^[a-z0-9_-]{1,64}$/).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(req: Request) {
  const refused = await fromThisServer(req);
  if (refused) return refused;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "validation", message: parsed.error.message }, { status: 400 });
  const { email, org: slug, groupIds, text, app, template, data } = parsed.data;
  const invalid = cardError(app, template, data);
  if (invalid) return Response.json({ error: "validation", message: invalid }, { status: 400 });

  const member = await db.membership.findFirst({
    where: { user: { email }, org: { slug } },
    include: { org: { select: { id: true, slug: true, name: true } } },
  });
  if (!member) return Response.json({ error: "forbidden", message: "not a member of this company" }, { status: 403 });

  const key =
    req.headers.get("idempotency-key")?.slice(0, 100) ||
    createHash("sha256").update(`${slug}\n${groupIds.join(",")}\n${text}\n${Date.now()}`).digest("hex").slice(0, 40);
  try {
    const groups = await sendToGroups(member.org, groupIds, text, `group:${key}`, toCard(app, template, data));
    return Response.json({ groups });
  } catch (err) {
    console.error("[notify/groups/send] failed:", err);
    return Response.json({ error: "hub_error", message: "could not reach the notification service" }, { status: 502 });
  }
}
