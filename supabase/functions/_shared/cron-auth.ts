// Edge Functions called by the database (pg_cron, enqueue_analysis) are deployed
// with verify_jwt=false: the caller sends the project's sb_secret_… key, which is
// not a JWT. Each function checks that bearer itself against CRON_SECRET.
// The database side reads the same key from Vault (public.edge_function_headers()).

function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** True when the request carries the CRON_SECRET bearer. False when the secret isn't set. */
export function isCronRequest(req: Request): boolean {
  const secret = Deno.env.get("CRON_SECRET") ?? "";
  const bearer = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  return secret !== "" && sameSecret(bearer, secret);
}

export function unauthorized(): Response {
  return new Response(JSON.stringify({ error: "unauthorized" }), {
    status: 401,
    headers: { "Content-Type": "application/json" },
  });
}
