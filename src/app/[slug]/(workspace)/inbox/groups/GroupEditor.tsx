"use client";

import Link from "next/link";
import { startTransition, useActionState, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { saveGroup } from "@/app/inbox-actions";
import { useLocale } from "@/i18n/client";

export type EditorPerson = { userId: string; name: string; email: string; role: "ADMIN" | "EMPLOYEE"; department: string | null; hr: boolean; task: boolean };
export type EditorEvent = { key: string; source: "hr" | "task"; th: string; en: string; ready: boolean };
type Field = "department" | "role" | "service";
type Rule = { field: Field; values: string[] };

const TEXT = {
  th: {
    name: "ชื่อกลุ่ม",
    namePh: "ระบุชื่อกลุ่ม",
    active: "เปิดใช้งานกลุ่ม",
    members: "สมาชิกผู้รับข้อความ",
    people: (n: number) => `${n} คน`,
    criteria: "เงื่อนไข",
    criteriaNote: "ค่าในเงื่อนไขเดียวกันใช้ OR (ตรงค่าใดค่าหนึ่ง)",
    logic: { or: "ตรงอย่างน้อย 1 เงื่อนไข (OR)", and: "ตรงทุกเงื่อนไข (AND)" },
    fields: { department: "แผนก", role: "บทบาท", service: "บัญชีที่เชื่อมแล้ว" } as Record<Field, string>,
    roles: { ADMIN: "Admin", EMPLOYEE: "พนักงาน" } as Record<string, string>,
    services: { hr: "HR", task: "Task" } as Record<string, string>,
    addRule: "เพิ่มเงื่อนไข",
    removeRule: "ลบเงื่อนไข",
    noDepartments: "ยังไม่มีแผนก (เพิ่มได้ที่ จัดการบริษัท › แผนก)",
    byHand: "เพิ่มรายบุคคล",
    findPerson: "ค้นหาชื่อหรืออีเมล",
    preview: "ตัวอย่างรายชื่อผู้รับ",
    more: (n: number) => `และอีก ${n} คน`,
    noneYet: "ยังไม่มีสมาชิก",
    events: "ข้อมูลที่ต้องการแจ้งเตือน",
    eventsNote: "Event ส่วนตัว (เช่น Comment ในงาน) ส่งเฉพาะผู้เกี่ยวข้องเสมอ ไม่ต้องเลือกที่นี่",
    soon: "เร็วๆ นี้",
    soonNote: "รอระบบต้นทางส่ง Event นี้มาที่ Portal",
    manual: "ส่งข้อความโดยผู้ดูแล",
    manualNote: "อนุญาตให้ผู้ดูแลส่งประกาศเข้ากลุ่ม",
    save: "บันทึกกลุ่ม",
    cancel: "ยกเลิก",
    footer: "การเลือกผู้รับไม่ได้ให้สิทธิ์ดูข้อมูลพนักงานหรืองานเพิ่ม · ข้อความจาก Task แสดงเฉพาะสมาชิกที่มีบัญชี Task",
  },
  en: {
    name: "Group name",
    namePh: "Name the group",
    active: "Group is active",
    members: "Recipients",
    people: (n: number) => `${n} people`,
    criteria: "Criteria",
    criteriaNote: "Values inside one criterion are OR (any of them)",
    logic: { or: "Match any criterion (OR)", and: "Match every criterion (AND)" },
    fields: { department: "Department", role: "Role", service: "Linked account" } as Record<Field, string>,
    roles: { ADMIN: "Admin", EMPLOYEE: "Employee" } as Record<string, string>,
    services: { hr: "HR", task: "Task" } as Record<string, string>,
    addRule: "Add criterion",
    removeRule: "Remove criterion",
    noDepartments: "No departments yet (add them under Manage company › Departments)",
    byHand: "Add people one by one",
    findPerson: "Search name or email",
    preview: "Recipients preview",
    more: (n: number) => `and ${n} more`,
    noneYet: "No members yet",
    events: "What to notify",
    eventsNote: "Personal events (e.g. task comments) always go only to the people involved; no need to pick them here",
    soon: "Coming soon",
    soonNote: "Waiting for the source system to send this event to the Portal",
    manual: "Admins can post",
    manualNote: "Let admins post announcements to the group",
    save: "Save group",
    cancel: "Cancel",
    footer: "Picking recipients grants no extra access to employee or task data · Task messages show only to members with a Task account",
  },
};

function matches(p: EditorPerson, r: Rule) {
  if (r.field === "department") return !!p.department && r.values.includes(p.department);
  if (r.field === "role") return r.values.includes(p.role);
  return r.values.some((v) => (v === "hr" && p.hr) || (v === "task" && p.task));
}

export function GroupEditor({
  slug,
  cancelHref,
  people,
  departments,
  events,
  initial,
}: {
  slug: string;
  cancelHref: string;
  people: EditorPerson[];
  departments: Record<string, string>;
  events: EditorEvent[];
  initial: { id?: string; name: string; active: boolean; logic: "and" | "or"; rules: Rule[]; userIds: string[]; events: string[]; manualSend: boolean };
}) {
  const locale = useLocale();
  const t = TEXT[locale];
  const [state, formAction, pending] = useActionState(saveGroup, undefined);
  const [name, setName] = useState(initial.name);
  const [logic, setLogic] = useState<"and" | "or">(initial.logic);
  const [rules, setRules] = useState<Rule[]>(initial.rules);
  const [userIds, setUserIds] = useState<string[]>(initial.userIds);
  const [query, setQuery] = useState("");

  const optionsFor = (field: Field): [string, string][] =>
    field === "department" ? Object.entries(departments)
      : field === "role" ? Object.entries(t.roles)
      : Object.entries(t.services);

  const live = rules.filter((r) => r.values.length > 0);
  const members = useMemo(() => {
    const hand = new Set(userIds);
    return people.filter((p) => hand.has(p.userId) || (live.length > 0 && (logic === "and" ? live.every((r) => matches(p, r)) : live.some((r) => matches(p, r)))));
  }, [people, userIds, live, logic]);

  const unusedField = (["department", "role", "service"] as Field[]).find((f) => !rules.some((r) => r.field === f));
  const q = query.trim().toLowerCase();
  const found = q ? people.filter((p) => !userIds.includes(p.userId) && `${p.name} ${p.email}`.toLowerCase().includes(q)).slice(0, 8) : [];
  const byId = new Map(people.map((p) => [p.userId, p]));

  return (
    <form
      className="group-editor"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      <input type="hidden" name="org" value={slug} />
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <input type="hidden" name="rules" value={JSON.stringify(live)} />
      <input type="hidden" name="userIds" value={JSON.stringify(userIds)} />
      <input type="hidden" name="logic" value={logic} />

      <section className="card ge-card">
        <div className="field">
          <label htmlFor="ge-name">{t.name}</label>
          <input id="ge-name" name="name" required maxLength={80} value={name} placeholder={t.namePh} onChange={(e) => setName(e.target.value)} />
        </div>
        <label className="ge-switch">
          <input type="checkbox" name="active" defaultChecked={initial.active} />
          {t.active}
        </label>
      </section>

      <section className="card ge-card">
        <div className="ge-head">
          <h4>{t.members}</h4>
          <span className="chip">{t.people(members.length)}</span>
        </div>

        <div className="ge-sub">{t.criteria} <small className="muted">· {t.criteriaNote}</small></div>
        {rules.length > 1 && (
          <div className="filterbar" role="group" aria-label={t.criteria}>
            {(["or", "and"] as const).map((l) => (
              <button key={l} type="button" className={logic === l ? "active" : ""} onClick={() => setLogic(l)} aria-pressed={logic === l}>{t.logic[l]}</button>
            ))}
          </div>
        )}
        {rules.map((r, i) => {
          const opts = optionsFor(r.field);
          return (
            <div key={i} className="ge-rule">
              <div className="ge-rule-top">
                <select
                  value={r.field}
                  aria-label={t.criteria}
                  onChange={(e) => setRules((rs) => rs.map((x, j) => (j === i ? { field: e.target.value as Field, values: [] } : x)))}
                >
                  {(["department", "role", "service"] as Field[])
                    .filter((f) => f === r.field || !rules.some((x) => x.field === f))
                    .map((f) => <option key={f} value={f}>{t.fields[f]}</option>)}
                </select>
                <button type="button" className="iconbtn" aria-label={t.removeRule} title={t.removeRule} onClick={() => setRules((rs) => rs.filter((_, j) => j !== i))}>
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
              {opts.length === 0 ? (
                <small className="muted">{t.noDepartments}</small>
              ) : (
                <div className="ge-values">
                  {opts.map(([v, label]) => (
                    <label key={v} className="ge-check">
                      <input
                        type="checkbox"
                        checked={r.values.includes(v)}
                        onChange={(e) => setRules((rs) => rs.map((x, j) => (j === i ? { ...x, values: e.target.checked ? [...x.values, v] : x.values.filter((y) => y !== v) } : x)))}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        {unusedField && (
          <button type="button" className="btn tiny" onClick={() => setRules((rs) => [...rs, { field: unusedField, values: [] }])}>
            <Plus size={14} aria-hidden="true" />{t.addRule}
          </button>
        )}

        <div className="ge-sub">{t.byHand}</div>
        <div className="field" style={{ margin: "6px 0" }}>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.findPerson} aria-label={t.findPerson} />
        </div>
        {found.length > 0 && (
          <div className="ge-found">
            {found.map((p) => (
              <button key={p.userId} type="button" className="ge-person" onClick={() => { setUserIds((u) => [...u, p.userId]); setQuery(""); }}>
                <Plus size={13} aria-hidden="true" /> {p.name} <small className="muted">{p.email}</small>
              </button>
            ))}
          </div>
        )}
        {userIds.length > 0 && (
          <div className="inbox-tags">
            {userIds.map((id) => (
              <button key={id} type="button" className="chip" onClick={() => setUserIds((u) => u.filter((x) => x !== id))} aria-label={`${t.removeRule}: ${byId.get(id)?.name ?? id}`}>
                {byId.get(id)?.name ?? id} <X size={11} aria-hidden="true" />
              </button>
            ))}
          </div>
        )}

        <div className="ge-sub">{t.preview}</div>
        {members.length === 0 ? (
          <small className="muted">{t.noneYet}</small>
        ) : (
          <div className="inbox-tags">
            {members.slice(0, 40).map((p) => <span key={p.userId} className="chip gray" title={p.email}>{p.name}</span>)}
            {members.length > 40 && <span className="chip gray">{t.more(members.length - 40)}</span>}
          </div>
        )}
      </section>

      <section className="card ge-card">
        <div className="ge-head"><h4>{t.events}</h4></div>
        {(["hr", "task"] as const).map((src) => (
          <div key={src} className="ge-events">
            <span className={`ge-src ${src}`}>{src === "hr" ? "HR" : "Task"}</span>
            <div className="ge-values">
              {events.filter((e) => e.source === src).map((e) => (
                <label key={e.key} className={`ge-check ${e.ready ? "" : "off"}`} title={e.ready ? undefined : t.soonNote}>
                  <input type="checkbox" name="events" value={e.key} defaultChecked={e.ready && initial.events.includes(e.key)} disabled={!e.ready} />
                  {e[locale]}{!e.ready && <small className="muted"> · {t.soon}</small>}
                </label>
              ))}
            </div>
          </div>
        ))}
        <small className="muted">{t.eventsNote}</small>
      </section>

      <section className="card ge-card">
        <label className="ge-switch">
          <input type="checkbox" name="manualSend" defaultChecked={initial.manualSend} />
          <span>
            <b>{t.manual}</b>
            <small className="muted" style={{ display: "block" }}>{t.manualNote}</small>
          </span>
        </label>
      </section>

      {state?.error && <div className="notice error">{state.error}</div>}
      <div className="form-actions">
        <Link href={cancelHref} className="btn">{t.cancel}</Link>
        <button className="btn primary" disabled={pending || !name.trim() || members.length === 0}>{t.save}</button>
      </div>
      <p className="low">{t.footer}</p>
    </form>
  );
}
