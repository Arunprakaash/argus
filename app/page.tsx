import { redirect } from "next/navigation";
import NoAccess from "@/components/NoAccess";
import { getAccess, requireViewer } from "@/lib/tenancy";
import { defaultWorkspace, orgSettingsPath } from "@/lib/shell";
import { noOrganizationsYet } from "@/lib/org-admin";

/** "/" → the last workspace used, else the first one, else org settings or setup. */
export default async function Home() {
  const viewer = await requireViewer();
  const access = await getAccess(viewer.id);
  const ws = await defaultWorkspace(access);
  if (ws) redirect(ws.path);
  if (access.orgs.length) redirect(orgSettingsPath(access.orgs[0].slug));
  if (await noOrganizationsYet()) redirect("/new");
  return <NoAccess email={viewer.email} />;
}
