import SignOutButton from "./SignOutButton";

/** Signed in, but not a member of anything yet. */
export default function NoAccess({ email, title = "No access yet", children }: { email: string; title?: string; children?: React.ReactNode }) {
  return (
    <main className="auth-card">
      <h1>{title}</h1>
      <p>
        {children ?? <>You&apos;re signed in as <b>{email}</b>, but you aren&apos;t in an organization on Argus. Open the invitation link from your email, or ask an admin to invite you.</>}
      </p>
      <div><SignOutButton /></div>
    </main>
  );
}
