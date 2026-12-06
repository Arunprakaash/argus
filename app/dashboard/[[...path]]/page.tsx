import { notFound, redirect } from "next/navigation";
import { getAccess, requireViewer, workspaceOfSession } from "@/lib/tenancy";
import { defaultWorkspace } from "@/lib/shell";

// Links from before workspaces (/dashboard/…, e.g. in old Slack and email
// alerts) → the same page in the right workspace.
const RENAMED: Record<string, string> = { performance: "analytics" };

export default async function LegacyDashboard({
  params,
  searchParams,
}: {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ path = [] }, sp] = await Promise.all([params, searchParams]);
  const viewer = await requireViewer();
  const access = await getAccess(viewer.id);

  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) for (const x of [v].flat()) if (x !== undefined) qs.append(k, x);
  const query = qs.toString() ? `?${qs}` : "";

  if (path[0] === "sessions" && path[1]) {
    const wsId = await workspaceOfSession(path[1]);
    const ws = access.workspaces.find((w) => w.id === wsId);
    if (!ws) notFound();
    redirect(`${ws.path}/${path.join("/")}${query}`);
  }
  const ws = await defaultWorkspace(access);
  if (!ws) redirect("/");
  const [first, ...rest] = path;
  redirect([ws.path, ...(first ? [RENAMED[first] ?? first, ...rest] : [])].join("/") + query);
}
