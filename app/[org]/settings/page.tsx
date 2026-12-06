import { requireOrg, canOrg } from "@/lib/tenancy";
import { ORG_PERMISSIONS, ROLE_INFO } from "@/lib/permissions";
import GeneralClient from "./GeneralClient";

export default async function OrgGeneralPage({ params }: { params: Promise<{ org: string }> }) {
  const { viewer, org } = await requireOrg((await params).org);
  return (
    <div className="content">
      <h1 className="page">{org.name}</h1>
      <p className="sub">Organization settings · you are {ROLE_INFO[org.role].title.toLowerCase()}</p>
      <GeneralClient
        org={{ id: org.id, name: org.name, slug: org.slug }}
        viewerId={viewer.id}
        canManage={canOrg(org, ORG_PERMISSIONS.manage)}
        canDelete={canOrg(org, ORG_PERMISSIONS.owners)}
      />
    </div>
  );
}
