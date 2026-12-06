import { requireOrg, canOrg } from "@/lib/tenancy";
import { ORG_PERMISSIONS } from "@/lib/permissions";
import { listOrgMembers, listOrgWorkspaces, listPendingInvitations } from "@/lib/org-admin";
import MembersClient from "./MembersClient";

export default async function MembersPage({ params }: { params: Promise<{ org: string }> }) {
  const { viewer, org } = await requireOrg((await params).org);
  const canMembers = canOrg(org, ORG_PERMISSIONS.members);
  const [members, workspaces, invitations] = await Promise.all([
    listOrgMembers(org.id),
    listOrgWorkspaces(org.id),
    canMembers ? listPendingInvitations(org.id) : Promise.resolve([]),
  ]);

  return (
    <div className="content">
      <h1 className="page">Members</h1>
      <p className="sub">
        Owners and admins see every workspace in {org.name}. Members see only the workspaces they&apos;re added to.
      </p>
      <MembersClient
        orgId={org.id}
        viewerId={viewer.id}
        canMembers={canMembers}
        canOwners={canOrg(org, ORG_PERMISSIONS.owners)}
        members={members}
        invitations={invitations}
        workspaces={workspaces.map((w) => ({ id: w.id, name: w.name }))}
      />
    </div>
  );
}
