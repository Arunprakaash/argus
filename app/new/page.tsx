import NoAccess from "@/components/NoAccess";
import { getAccess, requireViewer } from "@/lib/tenancy";
import { noOrganizationsYet } from "@/lib/org-admin";
import NewOrgForm from "./NewOrgForm";

/** Create an organization. Open to existing members, and to the very first user of a new deployment. */
export default async function NewOrgPage() {
  const viewer = await requireViewer();
  const access = await getAccess(viewer.id);
  const first = !access.orgs.length && (await noOrganizationsYet());
  if (!access.orgs.length && !first) return <NoAccess email={viewer.email} />;

  return (
    <main className="auth-card">
      <h1>{first ? "Set up Argus" : "New organization"}</h1>
      <NewOrgForm />
    </main>
  );
}
