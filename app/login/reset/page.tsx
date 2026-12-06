"use client";

import { useEffect, useState } from "react";
import AuthLayout from "@/components/AuthLayout";
import { AUTH_PATHS, MIN_PASSWORD } from "@/lib/auth-paths";
import { supabaseBrowser } from "@/lib/supabase-browser";

// The reset link signs the person in (via /auth/callback) and lands here.
export default function ResetPasswordPage() {
  const [status, setStatus] = useState<"checking" | "ready" | "expired">("checking");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    supabaseBrowser().auth.getUser().then(({ data }) => {
      if (data.user) { setEmail(data.user.email ?? ""); setStatus("ready"); }
      else setStatus("expired");
    });
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < MIN_PASSWORD) return setError(`Use at least ${MIN_PASSWORD} characters.`);
    setError(null);
    setLoading(true);
    const supabase = supabaseBrowser();
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      setLoading(false);
      return setError(error.message);
    }
    window.location.href = "/";
  }

  if (status === "checking") return <AuthLayout><p className="auth-sub">Checking your link…</p></AuthLayout>;

  if (status === "expired") {
    return (
      <AuthLayout>
        <h1 className="auth-title">Link expired</h1>
        <p className="auth-sub">This reset link was already used or has expired. Ask for a new one.</p>
        <a className="btn btn-primary auth-submit" href={AUTH_PATHS.forgot}>Send a new link</a>
        <p className="auth-alt"><a href={AUTH_PATHS.signIn}>Back to sign in</a></p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <h1 className="auth-title">Set a new password</h1>
      <p className="auth-sub">For <b>{email}</b>.</p>
      <form className="auth-form" onSubmit={save}>
        {/* Lets password managers save the new password against the right account. */}
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        <div className="auth-field">
          <label htmlFor="password">New password</label>
          <input id="password" className="inp" type="password" required minLength={MIN_PASSWORD} autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
          <span className="auth-hint">At least {MIN_PASSWORD} characters.</span>
        </div>
        {error && <p className="auth-msg err" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary auth-submit" disabled={loading}>{loading ? "Saving…" : "Save and sign in"}</button>
      </form>
    </AuthLayout>
  );
}
