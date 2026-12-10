import { Send } from "lucide-react";
import { sendAnnouncement } from "@/app/inbox-actions";
import { ActionForm } from "@/components/ActionForm";
import { orgPath, requireAdmin } from "@/lib/context";
import { db } from "@/lib/db";
import { orgPeople, resolveMembers } from "@/lib/inbox";
import { withLocale } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { AdminHeader } from "../AdminHeader";
import { INBOX_TEXT } from "../text";

export const dynamic = "force-dynamic";

export default async function SendPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ group?: string }> }) {
  const { slug } = await params;
  const { group: wanted } = await searchParams;
  const admin = await requireAdmin(slug);
  const locale = await getLocale();
  const t = INBOX_TEXT[locale];
  const base = withLocale(locale, orgPath(slug));
  const [groups, people] = await Promise.all([
    db.notifyGroup.findMany({ where: { orgId: admin.orgId, active: true, manualSend: true }, orderBy: { createdAt: "asc" } }),
    orgPeople(admin.orgId),
  ]);

  return (
    <>
      <AdminHeader base={base} locale={locale} tab="send" />
      <div className="card inbox-form">
        <div className="sec-header"><div><h3>{t.sendTitle}</h3><p>{t.sendSub}</p></div></div>
        {groups.length === 0 ? (
          <div className="inbox-empty">{t.noSendable}</div>
        ) : (
          <ActionForm action={sendAnnouncement} org={slug} submitLabel={t.sendBtn}>
            <div className="field">
              <label htmlFor="send-group">{t.to}</label>
              <select id="send-group" name="group" defaultValue={groups.some((g) => g.id === wanted) ? wanted : groups[0].id}>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>{g.name} · {t.recipients(resolveMembers(people, g).length)}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="send-text">{t.message}</label>
              <textarea id="send-text" name="text" required maxLength={2000} rows={5} placeholder={t.messagePh} />
            </div>
            <div className="notice"><Send size={13} aria-hidden="true" /> {t.sendNote}</div>
          </ActionForm>
        )}
      </div>
    </>
  );
}
