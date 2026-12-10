import Link from "next/link";
import { BellOff, Pencil, Pin, Settings } from "lucide-react";
import { markAllRead } from "@/app/inbox-actions";
import { orgPath, requireMember } from "@/lib/context";
import { listRooms } from "@/lib/inbox";
import { pushPublicKey } from "@/lib/push";
import { PushToggle } from "@/components/PushToggle";
import { withLocale } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { RoomIcon, shortTime } from "./parts";
import { INBOX_TEXT } from "./text";

export const dynamic = "force-dynamic";

export default async function InboxPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const member = await requireMember(slug);
  const locale = await getLocale();
  const t = INBOX_TEXT[locale];
  const base = withLocale(locale, orgPath(slug));
  const isAdmin = member.role === "ADMIN";

  const tab = sp.tab === "personal" || sp.tab === "group" ? sp.tab : "all";
  const q = (sp.q ?? "").trim().toLowerCase();
  const unreadOnly = sp.unread === "1";
  const all = await listRooms(member.orgId, member.userId, locale);
  const rooms = all.filter((r) =>
    (tab === "all" || r.kind === tab) &&
    (!unreadOnly || r.unread > 0) &&
    (!q || `${r.name} ${r.last?.text ?? ""}`.toLowerCase().includes(q)),
  );
  const link = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const v = { tab, q: sp.q, unread: unreadOnly ? "1" : undefined, ...over };
    for (const [k, val] of Object.entries(v)) if (val && !(k === "tab" && val === "all")) p.set(k, val);
    const s = p.toString();
    return `${base}/inbox${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <div className="sec-header inbox-head">
        <div>
          <h3 className="inbox-title">{t.title}</h3>
          <p>{t.subtitle}</p>
        </div>
        {isAdmin && (
          <div className="news-actions">
            <Link href={`${base}/inbox/groups`} className="btn tiny"><Settings size={14} aria-hidden="true" />{t.manage}</Link>
            <Link href={`${base}/inbox/send`} className="btn tiny primary"><Pencil size={14} aria-hidden="true" />{t.send}</Link>
          </div>
        )}
      </div>

      <PushToggle publicKey={pushPublicKey()} />

      <div className="card inbox-card">
        <div className="inbox-tools">
          <div className="filterbar" role="tablist">
            {(["all", "personal", "group"] as const).map((k) => (
              <Link key={k} href={link({ tab: k })} role="tab" aria-selected={tab === k} className={`inbox-tab ${tab === k ? "active" : ""}`}>
                {t.tabs[k]}
              </Link>
            ))}
          </div>
          <form className="inbox-search" action={`${base}/inbox`}>
            {tab !== "all" && <input type="hidden" name="tab" value={tab} />}
            <input name="q" defaultValue={sp.q ?? ""} placeholder={t.search} aria-label={t.search} />
            <label className="inbox-check">
              <input type="checkbox" name="unread" value="1" defaultChecked={unreadOnly} />
              {t.unreadOnly}
            </label>
            <button className="btn tiny">{t.searchBtn}</button>
          </form>
          <div className="inbox-row-between">
            <small className="muted">{t.pinnedTop}</small>
            <form action={markAllRead.bind(null, slug)}>
              <button className="inline-link" disabled={!all.some((r) => r.unread)}>{t.readAll}</button>
            </form>
          </div>
        </div>
        <div className="inbox-list">
          {rooms.length === 0 ? (
            <div className="inbox-empty">{all.length ? t.noMatch : t.noRooms}</div>
          ) : (
            rooms.map((r) => (
              <Link key={r.id} href={`${base}/inbox/${encodeURIComponent(r.id)}`} className="inbox-room">
                <RoomIcon room={r} />
                <span className="inbox-room-body">
                  <b>
                    <span className="inbox-ellipsis">{r.name}</span>
                    {r.pinned && <Pin size={13} aria-label={t.pinRoom} />}
                    {r.muted && <BellOff size={13} aria-label={t.mute} />}
                  </b>
                  <span className="inbox-ellipsis muted">{r.last?.text ?? t.noMessageYet}</span>
                </span>
                <span className="inbox-meta">
                  <small>{r.last ? shortTime(r.last.createdAt, locale) : ""}</small>
                  {r.unread > 0 && <span className={`inbox-count ${r.muted ? "muted" : ""}`}>{r.unread > 99 ? "99+" : r.unread}</span>}
                </span>
              </Link>
            ))
          )}
        </div>
      </div>
    </>
  );
}
