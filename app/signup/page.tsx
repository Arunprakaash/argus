import AuthLayout from "@/components/AuthLayout";
import { AUTH_PATHS } from "@/lib/auth-paths";

export const metadata = { title: "Get access · Argus" };

// Argus is invite-only (a database hook refuses accounts without an
// invitation): this page explains how to get in.
const STEPS = [
  "Ask an admin in your organization to invite your work email. They do it from Settings → Members.",
  "Open the invitation email and follow its link.",
  "Continue with Google, or set a password. You're in.",
];

export default function SignUpPage() {
  return (
    <AuthLayout>
      <h1 className="auth-title">Get access to Argus</h1>
      <p className="auth-sub">Argus is invite-only, so you join through your organization.</p>
      <ol className="auth-steps">
        {STEPS.map((s) => <li key={s}>{s}</li>)}
      </ol>
      <p className="auth-alt">Already have an account? <a href={AUTH_PATHS.signIn}>Sign in</a></p>
    </AuthLayout>
  );
}
