// Supabase Edge Function (Deno) — data retention purge.
// Invoked daily by pg_cron (job `purge-old-sessions`). Deletes sessions older
// than RETENTION_DAYS (default 90):
//   1. Removes recording objects from Supabase Storage
//   2. Deletes sessions rows — all child tables cascade automatically
//      (events, transcript_turns, flags, analyses, annotations, recordings,
//      mcp_calls about those sessions)
//   3. Deletes MCP audit rows (mcp_calls) older than the same cutoff
//
// Auth: deployed with verify_jwt=false because the cron job sends the
// project's sb_secret_… key, which is not a JWT, so the gateway's JWT check
// rejected every call with 401. The function checks the bearer itself against
// CRON_SECRET instead.
//
// POST {"dry_run": true} returns what would be purged without deleting.
//
// Secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (auto-provided),
//   CRON_SECRET (the bearer the cron job sends), RETENTION_DAYS (optional),
//   RECORDINGS_BUCKET (default: recordings)

import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const BUCKET = Deno.env.get("RECORDINGS_BUCKET") ?? "recordings";
const RETENTION_DAYS = Number(Deno.env.get("RETENTION_DAYS") ?? "90");
const CHUNK = 100;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function sameSecret(a: string, b: string) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

Deno.serve(async (req) => {
  const bearer = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!CRON_SECRET || !sameSecret(bearer, CRON_SECRET)) {
    return json({ error: "unauthorized" }, 401);
  }
  if (!Number.isFinite(RETENTION_DAYS) || RETENTION_DAYS < 7) {
    return json({ error: `refusing to run with RETENTION_DAYS=${RETENTION_DAYS}` }, 500);
  }

  let dryRun = false;
  try {
    dryRun = Boolean((await req.json())?.dry_run);
  } catch { /* empty body */ }

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE, {
    auth: { persistSession: false },
  });

  const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);

  // 1. Find sessions to purge + their storage keys
  const { data: sessions, error: fetchErr } = await supabase
    .from("sessions")
    .select("id, recordings(bucket_key)")
    .lt("created_at", cutoff.toISOString())
    .limit(5000);

  if (fetchErr) {
    console.error("fetch error:", fetchErr.message);
    return json({ error: fetchErr.message }, 500);
  }

  const sessionIds = (sessions ?? []).map((s: any) => s.id as string);
  const bucketKeys = (sessions ?? [])
    .flatMap((s: any) => (s.recordings ?? []).map((r: any) => r.bucket_key))
    .filter(Boolean) as string[];

  // MCP audit rows not tied to a session don't cascade; age them out here.
  let mcpCalls = 0;
  {
    const q = supabase.from("mcp_calls");
    const { error, count } = dryRun
      ? await q.select("id", { count: "exact", head: true }).lt("created_at", cutoff.toISOString())
      : await q.delete({ count: "exact" }).lt("created_at", cutoff.toISOString());
    if (error) console.error("mcp_calls purge error:", error.message);
    mcpCalls = count ?? 0;
  }

  if (dryRun || !sessionIds.length) {
    return json({
      mcpCalls,
      dryRun,
      retentionDays: RETENTION_DAYS,
      cutoff: cutoff.toISOString(),
      sessions: sessionIds.length,
      storageKeys: bucketKeys.length,
    });
  }

  // 2. Delete storage objects (log but don't abort — orphaned files are
  //    recoverable; orphaned DB rows are not)
  let storageErrors = 0;
  for (const keys of chunks(bucketKeys, CHUNK)) {
    const { error } = await supabase.storage.from(BUCKET).remove(keys);
    if (error) {
      storageErrors++;
      console.error("storage remove error:", error.message);
    }
  }

  // 3. Delete sessions in chunks — cascades to all child tables
  let purged = 0;
  for (const ids of chunks(sessionIds, CHUNK)) {
    const { error, count } = await supabase
      .from("sessions")
      .delete({ count: "exact" })
      .in("id", ids);
    if (error) {
      console.error("delete error:", error.message);
      return json({ error: error.message, purged }, 500);
    }
    purged += count ?? 0;
  }

  console.log(
    `purged ${purged} sessions (cutoff ${cutoff.toISOString()}, storage keys ${bucketKeys.length}, storage errors ${storageErrors})`,
  );
  return json({
    purged,
    mcpCalls,
    retentionDays: RETENTION_DAYS,
    cutoff: cutoff.toISOString(),
    storageKeysDeleted: bucketKeys.length,
    storageErrors,
  });
});
