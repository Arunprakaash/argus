import { redirect } from "next/navigation";
import { requireOrg } from "@/lib/tenancy";
import { orgSettingsPath } from "@/lib/shell";

/** /{org} → the first workspace the viewer can open there, else org settings. */
export default async function OrgHome({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const { org, access } = await requireOrg(slug);
  const ws = access.workspaces.find((w) => w.org.id === org.id);
  redirect(ws ? ws.path : orgSettingsPath(org.slug));
}
