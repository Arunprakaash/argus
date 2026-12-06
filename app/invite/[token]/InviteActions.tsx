"use client";

import { useState } from "react";
import GoogleButton from "@/components/GoogleButton";
import { AUTH_PATHS, MIN_PASSWORD, callbackUrl } from "@/lib/auth-paths";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { acceptInvite, signUpWithInvite } from "./actions";

export default function InviteActions({ token, email, signedIn }: { token: string; email: string; signedIn: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const here = `/invite/${token}`;

  async function done(p: Promise<{ ok: true; path: string } | { ok: false; error: string }>) {
    setBusy(true);
    setError(null);
    const r = await p;
    if (!r.ok) {
      setBusy(false);
      return setError(r.error);
    }
    window.location.href = r.path;
  }

  async function google() {
    setError(null);
    const { error } = await supabaseBrowser().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: callbackUrl(window.location.origin, here), queryParams: { login_hint: email } },
    });
    if (error) setError(error.message);
  }

  if (signedIn) {
    return (
      <>
        <button type="button" className="btn btn-primary auth-submit" disabled={busy} onClick={() => done(acceptInvite(token))}>
          {busy ? "Joining…" : "Accept invitation"}
        </button>
        {error && <p className="auth-msg err" role="alert">{error}</p>}
      </>
    );
  }

  return (
    <>
      <GoogleButton onClick={google} />
      <div className="auth-or">or create a password</div>
      <form className="auth-form" onSubmit={(e) => { e.preventDefault(); done(signUpWithInvite(token, { name, password })); }}>
        <div className="auth-field">
          <label htmlFor="email">Email</label>
          <input id="email" className="inp" value={email} readOnly autoComplete="username" />
        </div>
        <div className="auth-field">
          <label htmlFor="name">Your name</label>
          <input id="name" className="inp" autoComplete="name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="auth-field">
          <label htmlFor="password">Password</label>
          <input id="password" className="inp" type="password" required minLength={MIN_PASSWORD} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <span className="auth-hint">At least {MIN_PASSWORD} characters.</span>
        </div>
        {error && <p className="auth-msg err" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>{busy ? "Joining…" : "Create account and join"}</button>
      </form>
      <p className="auth-alt">Already have an account? <a href={`${AUTH_PATHS.signIn}?next=${encodeURIComponent(here)}`}>Sign in</a></p>
    </>
  );
}
