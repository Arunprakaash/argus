import { getViewer } from "@/lib/tenancy";
import { invitationByToken, type InvitationStatus } from "@/lib/invitations";
import { ROLE_INFO } from "@/lib/permissions";
import AuthLayout from "@/components/AuthLayout";
import SignOutButton from "@/components/SignOutButton";
import { AUTH_PATHS } from "@/lib/auth-paths";
import InviteActions from "./InviteActions";

const DEAD: Record<Exclude<InvitationStatus, "pending">, string> = {
  expired: "This invitation has expired. Ask for a new one.",
  revoked: "This invitation was withdrawn.",
  accepted: "This invitation was already used.",
};

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [inv, viewer] = await Promise.all([invitationByToken(token), getViewer()]);

  if (!inv || inv.status !== "pending") {
    const status = inv?.status as Exclude<InvitationStatus, "pending"> | undefined;
    return (
      <AuthLayout>
        <h1 className="auth-title">Invitation unavailable</h1>
        <p className="auth-sub">{status ? DEAD[status] : "This link isn't valid."}</p>
        <a className="btn btn-primary auth-submit" href={AUTH_PATHS.signIn}>Sign in</a>
      </AuthLayout>
    );
  }

  const mismatch = viewer && viewer.email.toLowerCase() !== inv.email;
  return (
    <AuthLayout>
      <h1 className="auth-title">Join {inv.orgName}</h1>
      <p className="auth-sub">
        {inv.invitedBy ? <><b>{inv.invitedBy}</b> invited you</> : "You're invited"} as {ROLE_INFO[inv.role].title.toLowerCase()}.
      </p>
      {mismatch ? (
        <>
          <p className="auth-msg">This invitation is for <b>{inv.email}</b>. You&apos;re signed in as {viewer.email}.</p>
          <div><SignOutButton /></div>
        </>
      ) : (
        <InviteActions token={token} email={inv.email} signedIn={!!viewer} />
      )}
    </AuthLayout>
  );
}
