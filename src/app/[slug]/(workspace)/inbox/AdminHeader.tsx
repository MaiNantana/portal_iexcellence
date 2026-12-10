import Link from "next/link";
import type { Locale } from "@/i18n";
import { INBOX_TEXT } from "./text";

/** Heading and tabs shared by the notification-group admin pages (handoff section 02). */
export function AdminHeader({ base, locale, tab }: { base: string; locale: Locale; tab: "groups" | "send" | "history" }) {
  const t = INBOX_TEXT[locale];
  const tabs = [
    ["groups", `${base}/inbox/groups`],
    ["send", `${base}/inbox/send`],
    ["history", `${base}/inbox/history`],
    ["inbox", `${base}/inbox`],
  ] as const;
  return (
    <>
      <div className="intro">
        <div className="eyebrow">{t.admin}</div>
        <h2>{t.adminTitle}</h2>
        <p className="low">{t.adminSub}</p>
      </div>
      <nav className="adminmenu">
        {tabs.map(([k, href]) => (
          <Link key={k} href={href} className={tab === k ? "on" : ""}>
            {t.adminTabs[k]}
          </Link>
        ))}
      </nav>
    </>
  );
}
