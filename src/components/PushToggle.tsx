"use client";

import { useEffect, useState } from "react";
import { BellRing, BellOff } from "lucide-react";
import { useLocale } from "@/i18n/client";

// "เปิดการแจ้งเตือนบนเครื่องนี้": Web Push for this browser / device (public/sw.js shows the
// notifications, /api/me/push stores the subscription). Each device is switched on separately.

const TEXT = {
  th: {
    on: "เปิดการแจ้งเตือนบนเครื่องนี้",
    off: "ปิดการแจ้งเตือนบนเครื่องนี้",
    working: "กำลังตั้งค่า...",
    enabled: "เครื่องนี้รับการแจ้งเตือนแล้ว แม้ไม่ได้เปิดหน้า Portal",
    test: "ทดสอบ",
    tested: "ส่งการแจ้งเตือนทดสอบแล้ว",
    denied: "เบราว์เซอร์บล็อกการแจ้งเตือนของเว็บนี้ไว้: เปิดได้ที่การตั้งค่าเว็บไซต์ (รูปกุญแจข้างที่อยู่เว็บ)",
    unsupported: "เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือนแบบ Push",
    ios: "iPhone / iPad: กดปุ่มแชร์ › \"เพิ่มไปยังหน้าจอโฮม\" แล้วเปิด Portal จากไอคอนนั้น จึงจะเปิดการแจ้งเตือนได้ (iOS 16.4 ขึ้นไป)",
    failed: "เปิดการแจ้งเตือนไม่สำเร็จ ลองใหม่อีกครั้ง",
  },
  en: {
    on: "Turn on notifications on this device",
    off: "Turn off notifications on this device",
    working: "Setting up...",
    enabled: "This device gets notifications even when the Portal isn't open",
    test: "Test",
    tested: "Test notification sent",
    denied: "The browser blocks notifications for this site: allow them in the site settings (the lock next to the address)",
    unsupported: "This browser doesn't support push notifications",
    ios: "iPhone / iPad: tap Share › \"Add to Home Screen\", then open the Portal from that icon to turn notifications on (iOS 16.4 or later)",
    failed: "Couldn't turn notifications on. Please try again.",
  },
};

function keyBytes(base64url: string) {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function save(sub: PushSubscription) {
  const res = await fetch("/api/me/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
  if (!res.ok) throw new Error(`save ${res.status}`);
}

type State = "loading" | "unsupported" | "ios" | "denied" | "off" | "on";

export function PushToggle({ publicKey }: { publicKey: string }) {
  const locale = useLocale();
  const t = TEXT[locale];
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    (async () => {
      const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
      if (!supported) return setState(ios && !standalone ? "ios" : "unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub && Notification.permission === "granted") {
        // Keep it tied to whoever is signed in on this browser now.
        save(sub).catch(() => {});
        return setState("on");
      }
      setState("off");
    })().catch(() => setState("unsupported"));
  }, []);

  const turnOn = async () => {
    setBusy(true);
    setNote("");
    try {
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      let sub = await reg.pushManager.getSubscription();
      const key = keyBytes(publicKey);
      // A subscription made with another server key can't receive our messages: replace it.
      const current = sub?.options.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
      if (sub && (!current || current.length !== key.length || current.some((b, i) => b !== key[i]))) {
        await sub.unsubscribe();
        sub = null;
      }
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await save(sub);
      setState("on");
    } catch {
      setNote(t.failed);
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    setBusy(true);
    setNote("");
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/me/push", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      setState("off");
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setNote("");
    const res = await fetch("/api/me/push/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lang: locale }) });
    setNote(res.ok ? t.tested : t.failed);
  };

  if (!publicKey || state === "loading") return null;
  return (
    <div className={`pushbox ${state === "on" ? "on" : ""}`}>
      {state === "on" ? (
        <>
          <span className="pushbox-text"><BellRing size={15} aria-hidden="true" /> {t.enabled}</span>
          <span className="pushbox-actions">
            <button type="button" className="btn tiny" onClick={test}>{t.test}</button>
            <button type="button" className="btn tiny" onClick={turnOff} disabled={busy}><BellOff size={14} aria-hidden="true" />{t.off}</button>
          </span>
        </>
      ) : state === "off" ? (
        <button type="button" className="btn tiny primary" onClick={turnOn} disabled={busy}>
          <BellRing size={14} aria-hidden="true" />{busy ? t.working : t.on}
        </button>
      ) : (
        <span className="pushbox-text muted">{state === "ios" ? t.ios : state === "denied" ? t.denied : t.unsupported}</span>
      )}
      {note && <span className="pushbox-note">{note}</span>}
    </div>
  );
}
