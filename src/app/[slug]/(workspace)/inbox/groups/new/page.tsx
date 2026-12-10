import { orgPath, requireAdmin } from "@/lib/context";
import { EVENTS, orgPeople } from "@/lib/inbox";
import { getDepartments } from "@/lib/portal";
import { withLocale } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { AdminHeader } from "../../AdminHeader";
import { GroupEditor } from "../GroupEditor";

export const dynamic = "force-dynamic";

export default async function NewGroupPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const admin = await requireAdmin(slug);
  const locale = await getLocale();
  const base = withLocale(locale, orgPath(slug));
  const [people, departments] = await Promise.all([orgPeople(admin.orgId), getDepartments(admin.orgId)]);
  return (
    <>
      <AdminHeader base={base} locale={locale} tab="groups" />
      <h3 className="ge-title">{locale === "th" ? "สร้างกลุ่มแจ้งเตือน" : "Create notification group"}</h3>
      <GroupEditor
        slug={slug}
        cancelHref={`${base}/inbox/groups`}
        people={people}
        departments={departments}
        events={EVENTS}
        initial={{ name: "", active: true, logic: "or", rules: [], userIds: [], events: [], manualSend: true }}
      />
    </>
  );
}
