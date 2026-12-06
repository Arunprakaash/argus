import { getViewer } from "@/lib/tenancy";
import { invitationByToken, type InvitationStatus } from "@/lib/invitations";
import { ROLE_INFO } from "@/lib/permissions";
import SignOutButton from "@/components/SignOutButton";
import InviteActions from "./InviteActions";

const DEAD: Record<Exclude<InvitationStatus, "pending">, string> = {
  expired: "This invitation has expired. Ask the person who invited you to send a new one.",
  revoked: "This invitation was withdrawn. Ask an admin of the organization for a new one.",
  accepted: "This invitation was already used. Sign in to continue.",
};

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [inv, viewer] = await Promise.all([invitationByToken(token), getViewer()]);

  if (!inv || inv.status !== "pending") {
    const status = inv?.status as Exclude<InvitationStatus, "pending"> | undefined;
    return (
      <main className="auth-card">
        <h1>Invitation unavailable</h1>
        <p>{status ? DEAD[status] : "This invitation link isn't valid. Check that you copied all of it."}</p>
        <a className="btn" href="/login">Go to sign in</a>
      </main>
    );
  }

  const mismatch = viewer && viewer.email.toLowerCase() !== inv.email;
  return (
    <main className="auth-card">
      <h1>Join {inv.orgName}</h1>
      <p>
        {inv.invitedBy ? <><b>{inv.invitedBy}</b> invited you</> : "You're invited"} to {inv.orgName} on Argus as{" "}
        {ROLE_INFO[inv.role].title.toLowerCase()}
        {inv.role === "member" && inv.workspaces.length > 0 && <> with access to {inv.workspaces.map((w) => w.name).join(", ")}</>}.
      </p>
      {mismatch ? (
        <>
          <p>
            This invitation is for <b>{inv.email}</b>, but you&apos;re signed in as <b>{viewer.email}</b>. Sign out and
            continue with {inv.email}.
          </p>
          <div><SignOutButton /></div>
        </>
      ) : (
        <InviteActions token={token} email={inv.email} signedIn={!!viewer} />
      )}
    </main>
  );
}
