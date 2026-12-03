import type { HubCard } from "@/lib/hub";

// The optional card fields of /api/notify and /api/notify/groups/send.

type Data = Record<string, unknown> | undefined;

/** `app` and `template` go together, except that Task sends `app: "task"` alone. */
export function cardError(app?: string, template?: string, data?: Data) {
  if ((template && !app) || (app && !template && app !== "task")) return "app and template go together";
  if (data && JSON.stringify(data).length > 8000) return "data is too large";
  return null;
}

export function toCard(app?: string, template?: string, data?: Data): HubCard | undefined {
  return app ? { app, template, data: data ?? {} } : undefined;
}
