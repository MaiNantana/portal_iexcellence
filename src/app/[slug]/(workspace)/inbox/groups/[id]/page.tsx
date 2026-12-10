import { notFound } from "next/navigation";
import { Trash2 } from "lucide-react";
import { deleteGroup } from "@/app/inbox-actions";
import { ConfirmButton } from "@/components/ConfirmButton";
import { orgPath, requireAdmin } from "@/lib/context";
import { db } from "@/lib/db";
import { EVENTS, orgPeople, parseEvents, parseIds, parseRules } from "@/lib/inbox";
import { getDepartments } from "@/lib/portal";
import { withLocale } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { AdminHeader } from "../../AdminHeader";
import { GroupEditor } from "../GroupEditor";

export const dynamic = "force-dynamic";

export default async function EditGroupPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const admin = await requireAdmin(slug);
  const locale = await getLocale();
  const th = locale === "th";
  const base = withLocale(locale, orgPath(slug));
  const group = await db.notifyGroup.findFirst({ where: { id, orgId: admin.orgId } });
  if (!group) notFound();
  const [people, departments] = await Promise.all([orgPeople(admin.orgId), getDepartments(admin.orgId)]);
  return (
    <>
      <AdminHeader base={base} locale={locale} tab="groups" />
      <div className="sec-header">
        <h3 className="ge-title">{th ? "แก้ไขกลุ่มแจ้งเตือน" : "Edit notification group"}</h3>
        <form action={deleteGroup.bind(null, slug, group.id)}>
          <ConfirmButton
            className="btn tiny danger"
            message={th ? `ลบกลุ่ม "${group.name}" และข้อความทั้งหมดในกลุ่ม?` : `Delete "${group.name}" and all of its messages?`}
            confirmLabel={th ? "ลบกลุ่ม" : "Delete group"}
          >
            <Trash2 size={14} aria-hidden="true" />{th ? "ลบกลุ่ม" : "Delete group"}
          </ConfirmButton>
        </form>
      </div>
      <GroupEditor
        slug={slug}
        cancelHref={`${base}/inbox/groups`}
        people={people}
        departments={departments}
        events={EVENTS}
        initial={{
          id: group.id,
          name: group.name,
          active: group.active,
          logic: group.logic === "and" ? "and" : "or",
          rules: parseRules(group.rules),
          userIds: parseIds(group.userIds),
          events: parseEvents(group.events),
          manualSend: group.manualSend,
        }}
      />
    </>
  );
}
