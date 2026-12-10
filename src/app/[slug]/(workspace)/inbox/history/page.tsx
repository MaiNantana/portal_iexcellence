import { orgPath, requireAdmin } from "@/lib/context";
import { db } from "@/lib/db";
import { withLocale, formatDateTime } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { AdminHeader } from "../AdminHeader";
import { INBOX_TEXT } from "../text";

export const dynamic = "force-dynamic";

export default async function HistoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const admin = await requireAdmin(slug);
  const locale = await getLocale();
  const t = INBOX_TEXT[locale];
  const base = withLocale(locale, orgPath(slug));
  const sent = await db.notifyMessage.findMany({
    where: { orgId: admin.orgId, source: "portal", byUserId: { not: null }, groupId: { not: null } },
    include: { group: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  return (
    <>
      <AdminHeader base={base} locale={locale} tab="history" />
      <div className="card inbox-card">
        <div className="sec-header" style={{ padding: "16px 18px 0" }}><div><h3>{t.historyTitle}</h3><p>{t.historySub}</p></div></div>
        {sent.length === 0 ? (
          <div className="inbox-empty">{t.noHistory}</div>
        ) : (
          <div className="inbox-table-wrap">
            <table className="inbox-table">
              <thead>
                <tr><th>{t.hTime}</th><th>{t.hGroup}</th><th>{t.hText}</th><th>{t.hBy}</th><th>{t.hCount}</th></tr>
              </thead>
              <tbody>
                {sent.map((m) => (
                  <tr key={m.id}>
                    <td className="nowrap">{formatDateTime(m.createdAt, locale)}</td>
                    <td>{m.group?.name ?? t.deleted}</td>
                    <td className="inbox-text">{m.text}</td>
                    <td>{m.byName}</td>
                    <td>{m.recipientCount ?? "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
