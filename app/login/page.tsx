"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { safeNextPath } from "@/lib/safe-redirect";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  // An error passed back from /auth/callback (e.g. "Argus is invite-only…").
  useEffect(() => setError(new URLSearchParams(window.location.search).get("error")), []);
  const [loading, setLoading] = useState(false);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  // Where to go after sign-in, e.g. back to the OAuth consent screen.
  const next = safeNextPath(typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("next") : null);

  async function signInWithGoogle() {
    setError(null);
    const supabase = supabaseBrowser();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    if (error) setError(error.message);
  }

  async function signInWithPassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const supabase = supabaseBrowser();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) setError(error.message);
    else window.location.href = next;
  }

  return (
    <main className="auth-card">
      <h1>Argus</h1>
      <button className="btn" onClick={signInWithGoogle}>Continue with Google</button>
      <div className="auth-or">or</div>
      <form onSubmit={signInWithPassword} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <input className="inp" type="email" required placeholder="Email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input className="inp" type="password" required placeholder="Password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button type="submit" className="btn btn-primary" disabled={loading}>{loading ? "Signing in…" : "Sign in"}</button>
      </form>
      {error && <p className="set-msg err">{error}</p>}
    </main>
  );
}
