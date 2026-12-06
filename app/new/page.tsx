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
    <main className="auth-card" style={{ maxWidth: 440 }}>
      <h1>{first ? "Set up Argus" : "New organization"}</h1>
      <p>
        An organization holds your team and its workspaces. Each workspace monitors one agent or environment.
        {first && " Existing interview data will appear in the first workspace."}
      </p>
      <NewOrgForm />
    </main>
  );
}
