"use client";

import { useState } from "react";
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
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(here)}`,
        queryParams: { login_hint: email },
      },
    });
    if (error) setError(error.message);
  }

  if (signedIn) {
    return (
      <>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => done(acceptInvite(token))}>
          {busy ? "Joining…" : "Accept invitation"}
        </button>
        {error && <span className="set-msg err">{error}</span>}
      </>
    );
  }

  return (
    <>
      <button type="button" className="btn" onClick={google}>Continue with Google</button>
      <div style={{ textAlign: "center", color: "var(--muted-2)", fontSize: 13 }}>or create a password</div>
      <form className="set-form" onSubmit={(e) => { e.preventDefault(); done(signUpWithInvite(token, { name, password })); }}>
        <input className="inp" value={email} disabled aria-label="Email" />
        <input className="inp" placeholder="Your name" autoComplete="name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        <input className="inp" type="password" required minLength={8} placeholder="Password (8+ characters)" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Creating account…" : "Create account and join"}</button>
      </form>
      {error && <span className="set-msg err">{error}</span>}
      <p style={{ fontSize: 13 }}>Already have an account? <a href={`/login?next=${encodeURIComponent(here)}`} style={{ textDecoration: "underline" }}>Sign in</a></p>
    </>
  );
}
