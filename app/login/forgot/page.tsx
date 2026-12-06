"use client";

import { useState } from "react";
import AuthLayout from "@/components/AuthLayout";
import { AUTH_PATHS, callbackUrl } from "@/lib/auth-paths";
import { supabaseBrowser } from "@/lib/supabase-browser";

// Email a link that signs the person in and opens the page to set a new password.
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const { error } = await supabaseBrowser().auth.resetPasswordForEmail(email.trim(), {
      redirectTo: callbackUrl(window.location.origin, AUTH_PATHS.reset),
    });
    setLoading(false);
    if (error) setError(error.message);
    else setSentTo(email.trim());
  }

  if (sentTo) {
    return (
      <AuthLayout>
        <h1 className="auth-title">Check your email</h1>
        <p className="auth-sub">
          If <b>{sentTo}</b> has an Argus account with a password, a link to reset it is on its way. Open it in this browser.
        </p>
        <p className="auth-alt"><a href={AUTH_PATHS.signIn}>Back to sign in</a></p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <h1 className="auth-title">Reset your password</h1>
      <p className="auth-sub">Enter your email and we&apos;ll send you a link to set a new one. Signed in with Google? Use Google instead.</p>
      <form className="auth-form" onSubmit={send}>
        <div className="auth-field">
          <label htmlFor="email">Email</label>
          <input id="email" className="inp" type="email" required autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        {error && <p className="auth-msg err" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary auth-submit" disabled={loading}>{loading ? "Sending…" : "Send reset link"}</button>
      </form>
      <p className="auth-alt"><a href={AUTH_PATHS.signIn}>Back to sign in</a></p>
    </AuthLayout>
  );
}
