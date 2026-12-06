"use client";

import { useEffect, useState } from "react";
import AuthLayout from "@/components/AuthLayout";
import GoogleButton from "@/components/GoogleButton";
import { AUTH_PATHS, callbackUrl } from "@/lib/auth-paths";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { safeNextPath } from "@/lib/safe-redirect";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Where to go after sign-in, e.g. back to the OAuth consent screen.
  const [next, setNext] = useState("/");

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setNext(safeNextPath(q.get("next")));
    // An error passed back from /auth/callback (e.g. "Argus is invite-only…").
    setError(q.get("error"));
  }, []);

  async function google() {
    setError(null);
    const { error } = await supabaseBrowser().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: callbackUrl(window.location.origin, next) },
    });
    if (error) setError(error.message);
  }

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const { error } = await supabaseBrowser().auth.signInWithPassword({ email, password });
    if (error) {
      setLoading(false);
      setError(error.message === "Invalid login credentials" ? "That email and password don't match." : error.message);
      return;
    }
    window.location.href = next;
  }

  return (
    <AuthLayout>
      <h1 className="auth-title">Sign in</h1>
      <p className="auth-sub">Welcome back. Sign in to review your sessions.</p>

      <GoogleButton onClick={google} />
      <div className="auth-or">or</div>

      <form className="auth-form" onSubmit={signIn}>
        <div className="auth-field">
          <label htmlFor="email">Email</label>
          <input id="email" className="inp" type="email" required autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="auth-field">
          <div className="auth-field-row">
            <label htmlFor="password">Password</label>
            <a href={AUTH_PATHS.forgot}>Forgot password?</a>
          </div>
          <input id="password" className="inp" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && <p className="auth-msg err" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary auth-submit" disabled={loading}>{loading ? "Signing in…" : "Sign in"}</button>
      </form>

      <p className="auth-alt">New to Argus? <a href={AUTH_PATHS.signUp}>Get access</a></p>
    </AuthLayout>
  );
}
