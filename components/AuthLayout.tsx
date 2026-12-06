import type { ReactNode } from "react";
import ArgusMark from "./ArgusMark";
import AuthIllustration from "./AuthIllustration";

// Sign-in, sign-up, password reset and invitations: brand panel on the left,
// the form on the right. On a phone the panel shrinks to a header.

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-brand">
        <div className="auth-logo"><ArgusMark width={26} /> Argus</div>
        <div className="auth-art"><AuthIllustration /></div>
        <p className="auth-brand-foot">Invite-only. An admin in your organization adds you.</p>
      </aside>
      <main className="auth-main">
        <div className="auth-panel">{children}</div>
      </main>
    </div>
  );
}
