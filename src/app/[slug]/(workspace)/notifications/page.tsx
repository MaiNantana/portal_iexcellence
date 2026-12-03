import Link from "next/link";
import { choosePrimary, resyncLineChannelAction, unlinkChannel, unlinkGroup } from "@/app/notify-actions";
import { ConfirmButton } from "@/components/ConfirmButton";
import { AddDiscordGroupForm, ConnectChannelButton, ConnectGroupButton, GroupTestButton, LineOaForm, RemoveLineOaButton, TestNotificationButton } from "@/components/NotifyConnect";
import { orgPath, requireMember } from "@/lib/context";
import { db } from "@/lib/db";
import { discordConfigured } from "@/lib/discord";
import { companyGroups, type NotifyGroup } from "@/lib/groups";
import { lineChannelSummary, ownLineOnly } from "@/lib/line-oa";
import { HUB_CHANNELS, hubConfigured, hubConnections, hubUserChannels, type HubConnection, type HubUserChannels } from "@/lib/hub";
import { defineText, withLocale } from "@/i18n";
import { getLocale } from "@/i18n/server";

const NAMES: Record<string, string> = { line: "LINE", telegram: "Telegram", discord: "Discord" };

const TEXT = defineText({
  th: {
    discord: {
      ok: { ok: true, text: "เชื่อม Discord แล้ว ✓ ดูข้อความยืนยันใน DM ของ Discord" },
      cancelled: { ok: false, text: "ยกเลิกการเชื่อม Discord" },
      error: { ok: false, text: "เชื่อม Discord ไม่สำเร็จ ลองใหม่อีกครั้ง" },
      off: { ok: false, text: "Discord ยังไม่เปิดให้ใช้งาน" },
      acting: { ok: false, text: "ระหว่างสวมรอยเชื่อม Discord แทนคนอื่นไม่ได้" },
    } as Record<string, { ok: boolean; text: string }>,
    back: "‹ กลับหน้าแรก",
    title: "ช่องทางรับแจ้งเตือน",
    guide: "คู่มือตั้งค่าทีละขั้นตอน ›",
    lead: (email: string) => `แจ้งเตือนจาก HR และ Task (เช่น งานรออนุมัติ งานใกล้ครบกำหนด) ยังส่งทางอีเมล ${email} เหมือนเดิม และส่งทางช่องทางที่เชื่อมไว้ด้านล่างด้วย`,
    notAvailable: "ยังไม่เปิดให้ใช้งาน",
    unreachable: "ติดต่อระบบแจ้งเตือนไม่ได้ ลองใหม่อีกครั้ง",
    primary: "★ ช่องทางหลัก",
    connected: "เชื่อมแล้ว",
    blocked: (name: string) => `เชื่อมแล้ว แต่บล็อกบัญชีแจ้งเตือนอยู่ · ปลดบล็อกใน ${name}`,
    notConnected: "ยังไม่เชื่อม",
    lineNoOa: "บริษัทยังไม่ได้ตั้งค่า LINE OA ของบริษัท จึงยังใช้แจ้งเตือนทาง LINE ไม่ได้",
    lineStale: "การเชื่อมเดิมใช้ไม่ได้แล้ว · เชื่อมใหม่กับ LINE OA ของบริษัท",
    lineVia: (oa: string) => `ส่งจาก ${oa}`,
    makePrimary: "ใช้เป็นช่องทางหลัก",
    unlinkConfirm: (name: string) => `ยกเลิกการรับแจ้งเตือนทาง ${name}?`,
    unlink: "ยกเลิก",
    primaryNote: "แจ้งเตือนส่งทางช่องทางหลักช่องทางเดียว ถ้าส่งไม่ถึง (บล็อก) จะลองอีกช่องทาง",
    discordLinked: (who: string) => `เชื่อมแล้ว · ${who} · รับเป็นข้อความส่วนตัว (DM)`,
    discordNotLinked: "ยังไม่เชื่อม · จะเข้าร่วมเซิร์ฟเวอร์ Discord ของ iExcellence เพื่อรับ DM",
    connectDiscord: "เชื่อม Discord",
    groups: "กลุ่มแจ้งเตือน",
    groupsLead: "ให้แจ้งเตือนจาก Task ส่งเข้ากลุ่ม LINE และช่อง Discord ของทีม เชื่อมได้หลายกลุ่ม แล้วเลือกกลุ่มใน Automation ของ Task เห็นเฉพาะ admin ของบริษัท",
    lineSoon: "กลุ่ม LINE: ตั้งค่า LINE OA ของบริษัทก่อน",
    telegramSoon: "กลุ่ม Telegram: เร็ว ๆ นี้ (รอผู้ให้บริการระบบแจ้งเตือน)",
    groupsGuide: "ขั้นตอนเชื่อมกลุ่ม ›",
    summary: "ภาพรวมการเชื่อมต่อของบริษัท ›",
    noGroups: "ยังไม่มีกลุ่มที่เชื่อมไว้",
    groupLeft: "บอทออกจากกลุ่มแล้ว · เชิญ LINE OA ของบริษัทกลับเข้ากลุ่ม",
    groupReconnect: "ยังผูกกับ OA อื่น · ไม่มีการส่งจนกว่าจะเชื่อมใหม่",
    discordLeft: "Webhook ถูกลบใน Discord แล้ว · ลบแล้วเพิ่มใหม่",
    unlinkGroupConfirm: (name: string) => `เลิกส่งแจ้งเตือนเข้า "${name}"?`,
    quota: "LINE นับโควตาข้อความของ OA บริษัทตามจำนวนสมาชิกในกลุ่ม ส่ง 1 ครั้งเข้ากลุ่ม 20 คน = 20 ข้อความ · Discord ไม่จำกัด",
    oa: "LINE OA ของบริษัท",
    oaNone: "ยังไม่ได้ตั้งค่า · แจ้งเตือนทาง LINE ทั้งส่วนตัวและกลุ่มส่งจาก LINE OA ของบริษัทเท่านั้น",
    oaOwn: (name: string, id: string) => `${name} · Channel ID ${id}`,
    oaNoLiff: "ต้องกรอก LIFF ID เพิ่ม กด แก้ไข / เปลี่ยน token",
    oaStatus: {
      active: "พร้อมใช้งาน",
      pending_webhook: "รอยืนยัน Webhook · เปิด Use webhook ใน LINE Developers › Messaging API แล้วกด Verify",
      invalid_token: "LINE ไม่รับ token แล้ว · กด แก้ไข / เปลี่ยน token",
    },
    oaPending: (users: number, groups: number) => `ยังต้องเชื่อมใหม่กับ OA นี้: ${users} คน, ${groups} กลุ่ม`,
    oaNotSynced: (code: string) =>
      code === "already_registered" ? "บันทึกแล้ว แต่ OA นี้ถูกลงทะเบียนไว้กับที่อื่นแล้ว" : `บันทึกแล้ว แต่ยังลงทะเบียนกับระบบแจ้งเตือน (Hub) ไม่สำเร็จ (${code})`,
    oaWebhook: "Webhook URL ของ OA (ตั้งให้อัตโนมัติแล้ว)",
    oaWebhookFail: "ตั้ง Webhook URL ให้ OA อัตโนมัติไม่สำเร็จ · ใส่ URL นี้เองใน LINE Developers › Messaging API › Webhook URL",
    oaResync: "ลงทะเบียนกับ Hub อีกครั้ง",
  },
  en: {
    discord: {
      ok: { ok: true, text: "Discord connected ✓ Check the confirmation in your Discord DMs" },
      cancelled: { ok: false, text: "Discord connection cancelled" },
      error: { ok: false, text: "Couldn't connect Discord. Please try again." },
      off: { ok: false, text: "Discord is not available yet" },
      acting: { ok: false, text: "You can't connect Discord while acting as someone else" },
    },
    back: "‹ Back to home",
    title: "Notification channels",
    guide: "Step-by-step setup guide ›",
    lead: (email: string) => `HR and Task notifications (such as approvals and tasks coming due) still go to ${email}, and also to the channels you connect below.`,
    notAvailable: "Not available yet",
    unreachable: "Can't reach the notification service. Please try again.",
    primary: "★ main channel",
    connected: "Connected",
    blocked: (name: string) => `Connected, but the notification account is blocked · unblock it in ${name}`,
    notConnected: "Not connected",
    lineNoOa: "Your company hasn't set up its LINE OA yet, so LINE notifications aren't available.",
    lineStale: "Your earlier connection no longer works · connect again with your company's LINE OA",
    lineVia: (oa: string) => `Sent from ${oa}`,
    makePrimary: "Make main channel",
    unlinkConfirm: (name: string) => `Stop notifications on ${name}?`,
    unlink: "Disconnect",
    primaryNote: "Notifications go to the main channel only. If it can't be reached (blocked), the other channel is tried.",
    discordLinked: (who: string) => `Connected · ${who} · sent as direct messages (DM)`,
    discordNotLinked: "Not connected · you'll join the iExcellence Discord server to receive DMs",
    connectDiscord: "Connect Discord",
    groups: "Notification groups",
    groupsLead: "Send Task notifications into your team's LINE groups and Discord channels. Connect as many as you need, then pick one in a Task Automation. Only company admins see this.",
    lineSoon: "LINE groups: set up your company LINE OA first",
    telegramSoon: "Telegram groups: coming soon (waiting for the notification provider)",
    groupsGuide: "How to connect a group ›",
    summary: "Company connection overview ›",
    noGroups: "No groups connected yet",
    groupLeft: "The bot left the group · invite your company's LINE OA back",
    groupReconnect: "Still bound to another OA · nothing is sent until you reconnect it",
    discordLeft: "The webhook was deleted in Discord · remove it and add a new one",
    unlinkGroupConfirm: (name: string) => `Stop notifications to "${name}"?`,
    quota: "LINE counts your OA's quota per group member: one message to a 20-person group = 20 messages. Discord has no quota.",
    oa: "Company LINE OA",
    oaNone: "Not set up · LINE notifications, personal and group, are only sent from your company's own LINE OA.",
    oaOwn: (name: string, id: string) => `${name} · Channel ID ${id}`,
    oaNoLiff: "A LIFF ID is needed: press Edit / replace token",
    oaStatus: {
      active: "Ready",
      pending_webhook: "Waiting for the webhook · turn on Use webhook in LINE Developers › Messaging API and press Verify",
      invalid_token: "LINE no longer accepts the token · press Edit / replace token",
    },
    oaPending: (users: number, groups: number) => `Still to reconnect with this OA: ${users} people, ${groups} groups`,
    oaNotSynced: (code: string) =>
      code === "already_registered" ? "Saved, but this OA is already registered elsewhere" : `Saved, but not registered with the notification service (Hub) yet (${code})`,
    oaWebhook: "The OA's webhook URL (set for you)",
    oaWebhookFail: "Couldn't set the OA's webhook URL automatically · enter this URL in LINE Developers › Messaging API › Webhook URL",
    oaResync: "Register with the Hub again",
  },
});

/** The member's own notification channels: LINE / Telegram (via the Notification Hub) and Discord. */
export default async function NotificationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ discord?: string }>;
}) {
  const { slug } = await params;
  const { discord: discordResult } = await searchParams;
  const member = await requireMember(slug);
  const locale = await getLocale();
  const t = TEXT[locale];

  // LINE only counts through the company's own OA.
  const oa = await lineChannelSummary(member.org.id);
  let hub: HubUserChannels | null = null;
  let staleLine = false;
  let hubError = false;
  if (hubConfigured()) {
    try {
      const own = ownLineOnly(oa, await hubUserChannels(member.org.slug, member.userId));
      hub = own;
      staleLine = own.stale;
    } catch (err) {
      console.error("[notifications] Hub status failed:", err);
      hubError = true;
    }
  }
  const discord = await db.discordLink.findUnique({ where: { userId: member.userId } });
  const hubChannels = hub ? [...new Set([...HUB_CHANNELS, ...Object.keys(hub.channels ?? {})])] : [];
  const linked = hubChannels.filter((c) => hub?.channels?.[c]?.status && hub.channels[c]!.status !== "not_linked");
  const banner = discordResult ? t.discord[discordResult] : undefined;

  // Company admins: the company's LINE groups (Hub) and Discord channels (webhooks), any number of each.
  const isAdmin = member.role === "ADMIN";
  const lineOn = Boolean(oa?.ready) && hubConfigured();
  let groups: NotifyGroup[] = [];
  let groupsError = false;
  if (isAdmin) ({ groups, hubError: groupsError } = await companyGroups(member.org));
  let connection: HubConnection | undefined;
  if (isAdmin && oa && hubConfigured()) {
    try {
      connection = (await hubConnections(member.org.slug))[0];
    } catch (err) {
      console.error("[notifications] Hub connection failed:", err);
    }
  }

  return (
    <article className="card panel article" style={{ maxWidth: 640 }}>
      <Link href={withLocale(locale, orgPath(slug))} className="inline-link">
        {t.back}
      </Link>
      <h1>{t.title}</h1>
      <p className="body">{t.lead(member.user.email)}</p>
      <p style={{ margin: "-8px 0 16px" }}>
        <Link href={withLocale(locale, orgPath(slug, "/notifications/guide"))} className="inline-link">
          {t.guide}
        </Link>
      </p>
      {banner && <div className={`notice ${banner.ok ? "ok" : "error"}`}>{banner.text}</div>}

      <h2 style={{ marginTop: 20 }}>LINE / Telegram</h2>
      {!hubConfigured() ? (
        <div className="notice">{t.notAvailable}</div>
      ) : hubError ? (
        <div className="notice error">{t.unreachable}</div>
      ) : (
        <>
          {hubChannels.map((c) => {
            const status = hub?.channels?.[c]?.status ?? "not_linked";
            const primary = hub?.primary === c;
            const name = NAMES[c] ?? c;
            return (
              <div key={c} className="workrow" style={{ flexWrap: "wrap" }}>
                <span className="wtitle">
                  <b>
                    {name} {primary && linked.length > 1 && t.primary}
                  </b>
                  <small>
                    {status === "connected" ? t.connected : status === "blocked" ? t.blocked(name) : c !== "line" ? t.notConnected : !oa?.ready ? t.lineNoOa : staleLine ? t.lineStale : t.notConnected}
                    {c === "line" && oa?.ready && ` · ${t.lineVia(oa.name)}`}
                  </small>
                </span>
                {status === "not_linked" ? (
                  (c === "telegram" || (c === "line" && oa?.ready)) && <ConnectChannelButton slug={slug} channel={c} />
                ) : (
                  <>
                    {!primary && linked.length > 1 && (
                      <form action={choosePrimary.bind(null, slug, c)}>
                        <button className="btn tiny">{t.makePrimary}</button>
                      </form>
                    )}
                    <form action={unlinkChannel.bind(null, slug, c)}>
                      <ConfirmButton className="btn tiny" message={t.unlinkConfirm(name)}>
                        {t.unlink}
                      </ConfirmButton>
                    </form>
                  </>
                )}
              </div>
            );
          })}
          {linked.length > 1 && <p className="body">{t.primaryNote}</p>}
        </>
      )}

      <h2 style={{ marginTop: 20 }}>Discord</h2>
      {!discordConfigured() ? (
        <div className="notice">{t.notAvailable}</div>
      ) : (
        <div className="workrow">
          <span className="wtitle">
            <b>Discord</b>
            <small>{discord ? t.discordLinked(discord.username ?? discord.discordUserId) : t.discordNotLinked}</small>
          </span>
          {discord ? (
            <form action={unlinkChannel.bind(null, slug, "discord")}>
              <ConfirmButton className="btn tiny" message={t.unlinkConfirm("Discord")}>
                {t.unlink}
              </ConfirmButton>
            </form>
          ) : (
            <a className="btn tiny primary" href={`/api/discord/connect?org=${encodeURIComponent(slug)}`}>
              {t.connectDiscord}
            </a>
          )}
        </div>
      )}

      {(linked.length > 0 || discord) && (
        <div style={{ marginTop: 20 }}>
          <TestNotificationButton slug={slug} />
        </div>
      )}

      {isAdmin && (
        <>
          <h2 style={{ marginTop: 28 }}>{t.groups}</h2>
          <p className="body" style={{ marginBottom: 12 }}>
            {t.groupsLead}{" "}
            <Link href={withLocale(locale, orgPath(slug, "/notifications/guide#groups"))} className="inline-link">
              {t.groupsGuide}
            </Link>{" "}
            · <Link href={withLocale(locale, orgPath(slug, "/admin?tab=notify"))} className="inline-link">
              {t.summary}
            </Link>
          </p>
          <div className="workrow" style={{ flexWrap: "wrap" }}>
            <span className="wtitle">
              <b>{t.oa}</b>
              <small>{oa ? t.oaOwn(oa.name, oa.channelId) : t.oaNone}</small>
              {oa && !oa.liffId && <small>{t.oaNoLiff}</small>}
              {oa?.liffId && !oa.hubSyncedAt && <small>{t.oaNotSynced(oa.hubError ?? "hub_off")}</small>}
              {connection && <small>{t.oaStatus[connection.status] ?? connection.status}</small>}
              {connection?.migration && connection.migration.usersPending + connection.migration.groupsPending > 0 && (
                <small>{t.oaPending(connection.migration.usersPending, connection.migration.groupsPending)}</small>
              )}
            </span>
            {oa?.liffId && hubConfigured() && connection?.status !== "active" && (
              <form action={resyncLineChannelAction.bind(null, slug)}>
                <button className="btn tiny">{t.oaResync}</button>
              </form>
            )}
            {oa && <RemoveLineOaButton slug={slug} />}
            <LineOaForm slug={slug} current={oa ? { channelId: oa.channelId, liffId: oa.liffId } : undefined} />
          </div>
          {oa?.hubWebhookUrl && connection?.status !== "active" && (
            <p className="body" style={{ fontSize: 13 }}>
              {oa.hubError === "webhook_not_set" ? t.oaWebhookFail : t.oaWebhook}: <code>{oa.hubWebhookUrl}</code>
            </p>
          )}
          {groupsError && <div className="notice error">{t.unreachable}</div>}
          {groups.length === 0 && <p className="body">{t.noGroups}</p>}
          {groups.map((g) => (
            <div key={g.groupId} className="workrow" style={{ flexWrap: "wrap" }}>
              <span className="wtitle">
                <b>{g.name}</b>
                <small>
                  {g.reconnect ? t.groupReconnect : g.status === "left" ? (g.channel === "discord" ? t.discordLeft : t.groupLeft) : `${NAMES[g.channel] ?? g.channel} · ${t.connected}`}
                </small>
              </span>
              {g.reconnect && lineOn && <ConnectGroupButton slug={slug} oaName={oa!.name} group={{ id: g.groupId, name: g.name }} />}
              {g.status === "connected" && <GroupTestButton slug={slug} groupId={g.groupId} name={g.name} />}
              <form action={unlinkGroup.bind(null, slug, g.groupId)}>
                <ConfirmButton className="btn tiny" message={t.unlinkGroupConfirm(g.name)}>
                  {t.unlink}
                </ConfirmButton>
              </form>
            </div>
          ))}
          <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
            {lineOn ? <ConnectGroupButton slug={slug} oaName={oa!.name} /> : <span className="chip warn">{t.lineSoon}</span>}
            <AddDiscordGroupForm slug={slug} />
          </div>
          <p className="body" style={{ marginTop: 12, fontSize: 13 }}>{t.telegramSoon}</p>
          {lineOn && <p className="body" style={{ marginTop: 4, fontSize: 13 }}>{t.quota}</p>}
        </>
      )}
    </article>
  );
}
