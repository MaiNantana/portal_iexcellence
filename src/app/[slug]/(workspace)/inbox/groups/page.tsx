import Link from "next/link";
import { Pencil, Plus, Users } from "lucide-react";
import { orgPath, requireAdmin } from "@/lib/context";
import { db } from "@/lib/db";
import { eventLabel, orgPeople, parseEvents, resolveMembers } from "@/lib/inbox";
import { withLocale } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { AdminHeader } from "../AdminHeader";
import { INBOX_TEXT } from "../text";

export const dynamic = "force-dynamic";

export default async function GroupsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const admin = await requireAdmin(slug);
  const locale = await getLocale();
  const t = INBOX_TEXT[locale];
  const base = withLocale(locale, orgPath(slug));
  const [groups, people] = await Promise.all([
    db.notifyGroup.findMany({ where: { orgId: admin.orgId }, orderBy: { createdAt: "asc" } }),
    orgPeople(admin.orgId),
  ]);

  return (
    <>
      <AdminHeader base={base} locale={locale} tab="groups" />
      <div className="sec-header">
        <div />
        <Link href={`${base}/inbox/groups/new`} className="btn primary tiny"><Plus size={14} aria-hidden="true" />{t.createGroup}</Link>
      </div>
      <div className="card inbox-card">
        {groups.length === 0 ? (
          <div className="inbox-empty">{t.noGroups}</div>
        ) : (
          <div className="inbox-list">
            {groups.map((g) => {
              const events = parseEvents(g.events);
              return (
                <div key={g.id} className="inbox-room static">
                  <span className="inbox-avatar group"><Users size={18} strokeWidth={1.75} aria-hidden="true" /></span>
                  <span className="inbox-room-body">
                    <b>
                      <span className="inbox-ellipsis">{g.name}</span>
                      {!g.active && <span className="chip gray">{t.inactive}</span>}
                    </b>
                    <span className="muted">{t.groupLine(resolveMembers(people, g).length, events.length, g.manualSend)}</span>
                    {events.length > 0 && (
                      <span className="inbox-tags">
                        {events.map((k) => <span key={k} className={`chip ${k.startsWith("hr.") ? "" : "blue"}`}>{eventLabel(k, locale)}</span>)}
                      </span>
                    )}
                  </span>
                  <Link href={`${base}/inbox/groups/${g.id}`} className="iconbtn" title={t.edit} aria-label={`${t.edit} ${g.name}`}><Pencil size={15} aria-hidden="true" /></Link>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <p className="notice" style={{ marginTop: 12 }}>{t.groupsNote}</p>
    </>
  );
}
