import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Bell, BellOff, ChevronRight, Info, Pin, PinOff } from "lucide-react";
import { sendAnnouncement, togglePinMessage, toggleRoomPref } from "@/app/inbox-actions";
import { ActionForm } from "@/components/ActionForm";
import { orgPath, requireMember } from "@/lib/context";
import { anyEventLabel, markRead, openRoom } from "@/lib/inbox";
import { withLocale } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { RoomIcon, shortTime } from "../parts";
import { INBOX_TEXT } from "../text";

export const dynamic = "force-dynamic";

export default async function RoomPage({ params }: { params: Promise<{ slug: string; room: string }> }) {
  const { slug, room: rawRoom } = await params;
  const roomId = decodeURIComponent(rawRoom);
  const member = await requireMember(slug);
  const locale = await getLocale();
  const t = INBOX_TEXT[locale];
  const base = withLocale(locale, orgPath(slug));
  const opened = await openRoom(member.orgId, member.userId, roomId, locale);
  if (!opened) notFound();
  const { room, messages } = opened;
  await markRead(member.orgId, member.userId, room.id);

  const isAdmin = member.role === "ADMIN";
  const isGroup = room.kind === "group";
  const pins = messages.filter((m) => m.pinned);
  const canPost = isAdmin && isGroup && !!room.group?.manualSend;

  return (
    <>
      <div className="sec-header inbox-head">
        <div className="inbox-room-title">
          <Link href={`${base}/inbox`} className="iconbtn" aria-label={t.back} title={t.back}><ArrowLeft size={17} aria-hidden="true" /></Link>
          <RoomIcon room={room} />
          <div>
            <h3>{room.name}</h3>
            <p>{isGroup ? t.members(room.memberCount ?? 0) : t.personalRoom}</p>
          </div>
        </div>
        <div className="news-actions">
          <form action={toggleRoomPref.bind(null, slug, room.id, "pinned")}>
            <button className="iconbtn" title={room.pinned ? t.unpinRoom : t.pinRoom} aria-label={room.pinned ? t.unpinRoom : t.pinRoom} aria-pressed={room.pinned}>
              {room.pinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />}
            </button>
          </form>
          <form action={toggleRoomPref.bind(null, slug, room.id, "muted")}>
            <button className="iconbtn" title={room.muted ? t.unmute : t.mute} aria-label={room.muted ? t.unmute : t.mute} aria-pressed={room.muted}>
              {room.muted ? <BellOff size={16} aria-hidden="true" /> : <Bell size={16} aria-hidden="true" />}
            </button>
          </form>
        </div>
      </div>

      <div className="card inbox-card">
        {pins.length > 0 && (
          <div className="inbox-pinbar">
            <Pin size={14} aria-hidden="true" />
            <div className="inbox-pinlist">
              {pins.map((m) => <div key={m.id} className="inbox-ellipsis">{m.text}</div>)}
            </div>
            <small>{t.pinnedCount(pins.length)}</small>
          </div>
        )}
        <div className="inbox-chat">
          {messages.length === 0 && <div className="inbox-empty">{t.noMessageYet}</div>}
          {messages.map((m) => {
            const mine = m.byUserId === member.userId;
            const label = anyEventLabel(m.event, locale);
            return (
              <div key={m.id} className={`inbox-bubble ${mine ? "mine" : ""}`}>
                <div className="inbox-bubble-head">
                  <small>{m.byName || t.system}{label ? ` · ${label}` : ""}</small>
                  {isAdmin && isGroup && (m.pinned || pins.length < 3) && (
                    <form action={togglePinMessage.bind(null, slug, m.id)}>
                      <button className="inbox-pinbtn" title={m.pinned ? t.unpinMsg : t.pinMsg} aria-label={m.pinned ? t.unpinMsg : t.pinMsg}>
                        {m.pinned ? <PinOff size={13} aria-hidden="true" /> : <Pin size={13} aria-hidden="true" />}
                      </button>
                    </form>
                  )}
                </div>
                <div className="inbox-text">{m.text}</div>
                {m.url && (
                  <a href={m.url} className="inline-link" target="_blank" rel="noopener noreferrer">
                    {t.openSource} <ChevronRight size={14} aria-hidden="true" />
                  </a>
                )}
                <small className="inbox-time">{shortTime(m.createdAt, locale)}{m.pinned ? ` · ${t.pinMsg}` : ""}</small>
              </div>
            );
          })}
        </div>
        {canPost ? (
          <div className="inbox-compose">
            <ActionForm action={sendAnnouncement} org={slug} submitLabel={t.composeBtn}>
              <input type="hidden" name="group" value={room.id} />
              <div className="field">
                <textarea name="text" required maxLength={2000} rows={2} placeholder={t.composePh} aria-label={t.composePh} />
              </div>
            </ActionForm>
          </div>
        ) : (
          <div className="notice inbox-note">
            <Info size={14} aria-hidden="true" /> {room.muted ? t.mutedNote : isGroup ? t.roomNote : t.personalNote}
          </div>
        )}
      </div>
    </>
  );
}
