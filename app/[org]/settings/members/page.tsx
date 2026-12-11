import { requireOrg, canOrg } from "@/lib/tenancy";
import { ORG_PERMISSIONS } from "@/lib/permissions";
import { listOrgMembers, listOrgWorkspaceNames, listPendingInvitations } from "@/lib/org-admin";
import MembersClient from "./MembersClient";

export default async function MembersPage({ params }: { params: Promise<{ org: string }> }) {
  const { viewer, org, access } = await requireOrg((await params).org);
  const canMembers = canOrg(org, ORG_PERMISSIONS.members);
  // People who manage members see every workspace; everyone else only the
  // workspaces they're in, so the page never names a workspace they can't open.
  const [allMembers, workspaces, invitations] = await Promise.all([
    listOrgMembers(org.id),
    canMembers
      ? listOrgWorkspaceNames(org.id)
      : access.workspaces.filter((w) => w.org.id === org.id).map((w) => ({ id: w.id as string, name: w.name })),
    canMembers ? listPendingInvitations(org.id) : Promise.resolve([]),
  ]);
  const visible = new Set(workspaces.map((w) => w.id));
  const members = canMembers
    ? allMembers
    : allMembers.map((m) => ({ ...m, grants: Object.fromEntries(Object.entries(m.grants).filter(([id]) => visible.has(id))) }));

  return (
    <div className="content set">
      <MembersClient
        orgId={org.id}
        viewerId={viewer.id}
        canMembers={canMembers}
        canOwners={canOrg(org, ORG_PERMISSIONS.owners)}
        members={members}
        invitations={invitations}
        workspaces={workspaces}
      />
    </div>
  );
}
