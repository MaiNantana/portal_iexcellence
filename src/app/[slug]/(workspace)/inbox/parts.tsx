import { CheckSquare, Clock, Megaphone, Users } from "lucide-react";
import type { Room } from "@/lib/inbox";
import { formatDateTime, type Locale } from "@/i18n";

export function RoomIcon({ room }: { room: Pick<Room, "kind" | "source"> }) {
  const Icon = room.kind === "group" ? Users : room.source === "task" ? CheckSquare : room.source === "hr" ? Clock : Megaphone;
  const cls = room.kind === "group" ? "group" : room.source;
  return (
    <span className={`inbox-avatar ${cls}`}>
      <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
    </span>
  );
}

/** Today: time only; otherwise date and time. */
export function shortTime(d: Date, locale: Locale) {
  const z = "Asia/Bangkok";
  const day = (x: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: z }).format(x);
  if (day(d) === day(new Date())) return new Intl.DateTimeFormat(locale === "th" ? "th-TH" : "en-GB", { hour: "2-digit", minute: "2-digit", timeZone: z }).format(d);
  return formatDateTime(d, locale);
}
