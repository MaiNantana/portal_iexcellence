"use client";

import { ClipboardCheck, House, LayoutGrid, MessageSquare, Zap } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { defineText, stripLocale } from "@/i18n";
import { useLocale } from "@/i18n/client";

const TEXT = defineText({
  th: { home: "หน้าแรก", work: "งานของฉัน", services: "บริการ", shortcuts: "ทางลัด", inbox: "ข้อความ", unread: (n: number) => `${n} ข้อความที่ยังไม่อ่าน`, main: "เมนูหลัก", quick: "ทางเข้าอย่างรวดเร็ว" },
  en: { home: "Home", work: "My work", services: "Services", shortcuts: "Shortcuts", inbox: "Messages", unread: (n: number) => `${n} unread`, main: "Main menu", quick: "Quick access" },
});

const ITEMS = [
  { path: "", key: "home", Icon: House },
  { path: "/my-work", key: "work", Icon: ClipboardCheck },
  { path: "#services", key: "services", Icon: LayoutGrid },
  { path: "/launcher", key: "shortcuts", Icon: Zap },
  { path: "/inbox", key: "inbox", Icon: MessageSquare },
] as const;

/** Unread badge on the Messages item. */
function Badge({ n, label }: { n: number; label: string }) {
  if (n <= 0) return null;
  return <span className="navbadge" aria-label={label}>{n > 99 ? "99+" : n}</span>;
}

/** Header icon button for Messages with the unread count; phones use the bottom menu instead. */
export function InboxButton({ base, unread = 0 }: { base: string; unread?: number }) {
  const t = TEXT[useLocale()];
  const path = stripLocale(usePathname()).path;
  const label = unread > 0 ? `${t.inbox} · ${t.unread(unread)}` : t.inbox;
  return (
    <Link href={`${base}/inbox`} className={`iconbtn inboxbtn ${isOn(path, base, "/inbox") ? "sel" : ""}`} title={label} aria-label={label}>
      <MessageSquare size={17} strokeWidth={1.75} aria-hidden="true" />
      <Badge n={unread} label={t.unread(unread)} />
    </Link>
  );
}

/** Whether a menu item is the current page; Messages also covers its rooms and group pages. */
function isOn(path: string, base: string, item: string) {
  const target = stripLocale(base + item).path;
  if (item === "/inbox") return path === target || path.startsWith(`${target}/`);
  return path === target;
}

/** `base` is the tenant root in the current language, e.g. "/th/abc". */
export function TopNav({ base }: { base: string }) {
  const t = TEXT[useLocale()];
  // Compared without the language segment: it doesn't matter which form the router reports.
  const path = stripLocale(usePathname()).path;
  return (
    <nav className="topnav" aria-label={t.main}>
      {/* Messages is an icon button among the header tools on wide screens (see InboxButton). */}
      {ITEMS.filter((i) => i.key !== "inbox").map((i) => (
        <Link key={i.path} href={base + i.path} className={isOn(path, base, i.path) ? "sel" : ""}>
          <i.Icon size={16} strokeWidth={1.75} aria-hidden="true" />
          {t[i.key]}
        </Link>
      ))}
    </nav>
  );
}

export function MobileDock({ base, unread = 0 }: { base: string; unread?: number }) {
  const t = TEXT[useLocale()];
  const path = stripLocale(usePathname()).path;
  return (
    <nav className="mobile-dock" aria-label={t.quick}>
      {ITEMS.map((i) => (
        <Link key={i.path} href={base + i.path} className={isOn(path, base, i.path) ? "sel" : ""}>
          <span className="dock-icon">
            <i.Icon size={21} strokeWidth={1.75} aria-hidden="true" />
            {i.key === "inbox" && <Badge n={unread} label={t.unread(unread)} />}
          </span>
          {t[i.key]}
        </Link>
      ))}
    </nav>
  );
}
