import SignOutButton from "./SignOutButton";

/** Signed in, but not a member of anything yet. */
export default function NoAccess({ email, title = "No access yet", children }: { email: string; title?: string; children?: React.ReactNode }) {
  return (
    <main className="auth-card">
      <h1>{title}</h1>
      <p>
        {children ?? <>You&apos;re signed in as <b>{email}</b>. Open your invitation link, or ask an admin to invite you.</>}
      </p>
      <div><SignOutButton /></div>
    </main>
  );
}
