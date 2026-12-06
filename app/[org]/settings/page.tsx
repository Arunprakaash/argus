import { requireOrg, canOrg } from "@/lib/tenancy";
import { ORG_PERMISSIONS } from "@/lib/permissions";
import GeneralClient from "./GeneralClient";

export default async function OrgGeneralPage({ params }: { params: Promise<{ org: string }> }) {
  const { viewer, org } = await requireOrg((await params).org);
  return (
    <div className="content set">
      <div className="set-head"><h1 className="page">General</h1></div>
      <GeneralClient
        org={{ id: org.id, name: org.name, slug: org.slug, logoUrl: org.logoUrl }}
        viewerId={viewer.id}
        canManage={canOrg(org, ORG_PERMISSIONS.manage)}
        canDelete={canOrg(org, ORG_PERMISSIONS.owners)}
      />
    </div>
  );
}
