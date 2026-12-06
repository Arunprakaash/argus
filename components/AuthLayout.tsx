import type { ReactNode } from "react";
import ArgusMark from "./ArgusMark";

// Sign-in, sign-up, password reset and invitations: brand panel on the left,
// the form on the right. On a phone the panel shrinks to a header.

const POINTS = [
  "Transcripts, replays and response times for every session",
  "Flags when the agent skips a question or goes off script",
  "Notes and @mentions to review sessions with your team",
];

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-brand">
        <div className="auth-logo"><ArgusMark width={26} /> Argus</div>
        <div className="auth-pitch">
          <h2>See every interview your agent runs.</h2>
          <ul>
            {POINTS.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </div>
        <p className="auth-brand-foot">Invite-only. An admin in your organization adds you.</p>
      </aside>
      <main className="auth-main">
        <div className="auth-panel">{children}</div>
      </main>
    </div>
  );
}
