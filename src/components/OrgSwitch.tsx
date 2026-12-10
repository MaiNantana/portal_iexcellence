"use client";

import { useRef, useTransition } from "react";

/** Company picker in the header: choosing a company switches to it straight away (no extra button). */
export function OrgSwitch({
  orgs,
  current,
  label,
  action,
}: {
  orgs: { id: string; name: string }[];
  current: string;
  label: string;
  action: (form: FormData) => Promise<void>;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form ref={formRef} action={action} className="orgswitch-form">
      <select
        name="orgId"
        defaultValue={current}
        className="orgswitch"
        aria-label={label}
        aria-busy={pending}
        disabled={pending}
        onChange={(e) => {
          const data = new FormData();
          data.set("orgId", e.currentTarget.value);
          startTransition(() => action(data));
        }}
      >
        {orgs.map((o) => (
          <option key={o.id} value={o.id}>{o.name}</option>
        ))}
      </select>
    </form>
  );
}
