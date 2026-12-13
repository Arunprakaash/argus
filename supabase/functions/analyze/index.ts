// Supabase Edge Function (Deno) — analysis worker.
// Invoked by enqueue_analysis and a pg_cron safety net (net.http_post with the
// CRON_SECRET bearer, see _shared/cron-auth.ts). Drains the `analysis_jobs`
// pgmq queue and analyses stored session data: question coverage (LLM), the
// completion verdict, and rule-based behaviour flags (see _shared/signals.ts). A job that keeps
// failing is archived after MAX_ATTEMPTS reads instead of retrying forever.
//
// Secrets (set via the Management API, see DEPLOY.md):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (auto-provided)
//   CRON_SECRET      the bearer callers must send
//   LLM_API_KEY      chat-completions key (falls back to OPENAI_API_KEY)
//   LLM_BASE_URL     OpenAI-compatible endpoint, e.g. https://api.groq.com/openai/v1
//                    (unset = OpenAI)
//   ANALYSIS_MODEL   the coverage model
//   ANALYSIS_BATCH   sessions per invocation (default 3; keeps Groq's free
//                    per-minute token cap and the function wall clock happy)
//   OPENAI_API_KEY   only for transcript embeddings (semantic search)
//   RESEND_API_KEY, RESEND_FROM (optional), ARGUS_APP_URL (dashboard links in alerts)

import { createClient } from "npm:@supabase/supabase-js@2";
import OpenAI from "npm:openai@4";
import { AGENT_PROFILE_KEY, coveragePrompt, resolveAgentProfile, type AgentProfile } from "../_shared/agent-profile.ts";
import { alertSlack, alertSubject, alertText, alertWebhook, notifyOn, type Alert, type NotifyOn } from "../_shared/alert.ts";
import { isCronRequest, unauthorized } from "../_shared/cron-auth.ts";
import { allRows } from "../_shared/db-pages.ts";
import { postJsonOutbound } from "../_shared/outbound.ts";
import { closedEarlyCalls, SIGNAL_FLAGS, talkOvers, type SpokenTurn } from "../_shared/signals.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY") ?? "";
const LLM_API_KEY = Deno.env.get("LLM_API_KEY") || OPENAI_API_KEY;
const LLM_BASE_URL = Deno.env.get("LLM_BASE_URL") || undefined;
const MODEL = Deno.env.get("ANALYSIS_MODEL") ?? "gpt-4o-mini";

const BATCH = Number(Deno.env.get("ANALYSIS_BATCH") ?? 3); // jobs per invocation
const VT = 300; // visibility timeout seconds (> worst-case processing incl. 429 backoff)
// Reads of one job before it is archived as failed (each read is one attempt).
const MAX_ATTEMPTS = 5;

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false },
});
// The SDK retries 429s honouring Retry-After; free tiers rate-limit per minute.
const llm = new OpenAI({ apiKey: LLM_API_KEY, baseURL: LLM_BASE_URL, maxRetries: 6 });
const embeddingsClient = OPENAI_API_KEY ? new OpenAI({ apiKey: OPENAI_API_KEY }) : null;

// gpt-oss models (Groq) reason before answering; reasoning tokens count toward
// max_tokens, so give them room and keep the effort low for these yes/no checks.
function modelParams(model: string): Record<string, unknown> {
  return model.startsWith("openai/gpt-oss")
    ? { max_tokens: 4096, reasoning_effort: "low" }
    : { max_tokens: 1024 };
}

// ── LLM helpers ───────────────────────────────────────────────────────────────
async function askJson<T>(model: string, system: string, user: string): Promise<T> {
  const resp = await llm.chat.completions.create({
    model,
    temperature: 0,
    ...modelParams(model),
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: `${system}\n\nRespond ONLY with a single valid JSON object, no prose.`,
      },
      { role: "user", content: user },
    ],
  } as OpenAI.ChatCompletionCreateParamsNonStreaming);
  const text = resp.choices[0]?.message?.content ?? "{}";
  return JSON.parse(text) as T;
}

// Port of judge/question_coverage.yaml — one target question at a time, in the profile's words.
async function judgeQuestionAsked(profile: AgentProfile, question: string, agentMessages: string): Promise<boolean> {
  const { system, user } = coveragePrompt(profile, question, agentMessages);
  const out = await askJson<{ asked?: unknown }>(MODEL, system, user);
  // Anything but a real boolean is a bad answer: throw so the job is retried
  // rather than counting a question as asked (Boolean("false") is true).
  if (typeof out.asked !== "boolean") throw new Error(`coverage: no yes/no answer for "${question.slice(0, 60)}"`);
  return out.asked;
}

// ── analyses ────────────────────────────────────────────────────────────────────
type Turn = { role: string; text: string; ts: string; item_id: string | null; interrupted: boolean; metrics: Record<string, unknown> | null };
type ToolEvent = { id: number; dedupe_key: string | null; ts: string; payload: any };

/** Everything the agent said, numbered. */
function agentMessages(turns: Turn[]): string {
  return turns
    .filter((t) => t.role === "assistant" && t.text.trim())
    .map((t, i) => `[${i + 1}] ${t.text.trim()}`)
    .join("\n\n");
}

/** Every tool call in the session, paired with its output and the event it came in. */
function toolCalls(events: ToolEvent[]) {
  return events.flatMap((e) => {
    const calls = e.payload?.function_calls ?? [];
    const outputs = e.payload?.function_call_outputs ?? [];
    return calls.map((c: any, i: number) => ({
      name: String(c?.name ?? ""),
      output: outputs[i] as unknown,
      ts: e.ts,
      key: `${e.dedupe_key ?? e.id}:${i}`,
    }));
  });
}

async function runCoverageRecheck(profile: AgentProfile, fixedQuestions: string[], turns: Turn[]) {
  const transcript = agentMessages(turns);
  // Sequential on purpose: parallel bursts trip per-minute token limits.
  const missing: string[] = [];
  for (const q of fixedQuestions) {
    if (!(await judgeQuestionAsked(profile, q, transcript))) missing.push(q);
  }
  return { missing };
}

/** A turn's speaking window from its LiveKit metrics; null when it has none. */
function spokenTurn(t: Turn): SpokenTurn | null {
  const from = Number(t.metrics?.started_speaking_at);
  const to = Number(t.metrics?.stopped_speaking_at);
  if (!t.item_id || (t.role !== "user" && t.role !== "assistant") || !(from > 0) || !(to >= from)) return null;
  return { key: t.item_id, role: t.role, from, to, interrupted: t.interrupted };
}

/** The rule-based flags (see _shared/signals.ts), as flag rows. */
function signalFlags(profile: AgentProfile, sessionId: string, ws: string, turns: Turn[], events: ToolEvent[]) {
  const row = (type: string, key: string, ts: string, data: unknown) =>
    ({ session_id: sessionId, workspace_id: ws, type, dedupe_key: `${type}:${key}`, ts, data });
  const said = new Map(turns.map((t) => [t.item_id, t.text]));
  return [
    ...closedEarlyCalls(profile, toolCalls(events)).map((c) =>
      row(SIGNAL_FLAGS.closedEarly, c.key, c.ts, { output: c.output ?? null })),
    ...talkOvers(turns.flatMap((t) => spokenTurn(t) ?? [])).map((o) =>
      row(SIGNAL_FLAGS.talkedOver, o.key, new Date(o.at * 1000).toISOString(), { kind: o.kind, agent_said: said.get(o.key) ?? "" })),
  ];
}

/** Replaces the session's rule-based flags, so a re-run reflects the current rules. */
async function saveSignalFlags(sessionId: string, rows: ReturnType<typeof signalFlags>) {
  const { error: delError } = await supabase.from("flags").delete()
    .eq("session_id", sessionId).in("type", Object.values(SIGNAL_FLAGS));
  if (delError) throw new Error(`clear signal flags: ${delError.message}`);
  if (!rows.length) return;
  const { error } = await supabase.from("flags").upsert(rows, { onConflict: "session_id,dedupe_key" });
  if (error) throw new Error(`save signal flags: ${error.message}`);
}

// ── per-job processing ────────────────────────────────────────────────────────────
// `silent` jobs (backfills/re-runs of old sessions) skip Slack/email/webhook alerts.
// A failed LLM step throws after its error is recorded, so the job is retried;
// on the last attempt the errors stand and the session is alerted on anyway.
async function processJob(sessionId: string, opts: { silent: boolean; lastAttempt: boolean }) {
  // A failed read throws, so the job is retried instead of analysing partial data.
  const { data: session, error: sessionError } = await supabase
    .from("sessions")
    .select("id, workspace_id, status, completion_reason, fixed_questions, started_at, ended_at")
    .eq("id", sessionId)
    .maybeSingle();
  if (sessionError) throw new Error(`session: ${sessionError.message}`);
  if (!session) return; // deleted since it was queued
  const ws = session.workspace_id as string;

  const [turnList, evs] = await Promise.all([
    allRows<Turn>("transcript_turns", (from, to) =>
      supabase.from("transcript_turns").select("role, text, ts, item_id, interrupted, metrics").eq("session_id", sessionId)
        .order("ts").order("id").range(from, to)),
    allRows<ToolEvent>("events", (from, to) =>
      supabase.from("events").select("id, dedupe_key, ts, payload").eq("session_id", sessionId)
        .eq("type", "function_tools_executed").order("ts").order("id").range(from, to)),
  ]);
  const fixedQuestions: string[] = (session.fixed_questions ?? []) as string[];
  const profile = resolveAgentProfile(await getSetting(ws, AGENT_PROFILE_KEY));

  const writes: Array<PromiseLike<{ error: { message: string } | null }>> = [];
  const failed: string[] = [];

  // 1) coverage re-check (when the profile checks coverage)
  if (profile.coverage) {
    try {
      const verdict = await runCoverageRecheck(profile, fixedQuestions, turnList);
      writes.push(upsertAnalysis(sessionId, "coverage_recheck", verdict, MODEL));
    } catch (err) {
      writes.push(upsertAnalysisError(sessionId, "coverage_recheck", err));
      failed.push("coverage_recheck");
    }
  }

  // 2) completion check (rule-based, cheap) + duration backfill
  let durationSec: number | null = null;
  if (session.started_at && session.ended_at) {
    durationSec =
      (new Date(session.ended_at).getTime() - new Date(session.started_at).getTime()) / 1000;
    writes.push(supabase.from("sessions").update({ duration_sec: durationSec }).eq("id", sessionId));
  }
  const completionVerdict = {
    status: session.status,
    reason: session.completion_reason,
    cleanlyCompleted: session.status === "completed",
    durationSec,
  };
  writes.push(upsertAnalysis(sessionId, "completion", completionVerdict, "rule-based"));

  // 3) behaviour flags (rule-based); a failed save throws, so the job is retried
  await saveSignalFlags(sessionId, signalFlags(profile, sessionId, ws, turnList, evs));

  const writeError = (await Promise.all(writes)).find((r) => r.error)?.error;
  if (writeError) throw new Error(`save analyses: ${writeError.message}`);
  if (failed.length && !opts.lastAttempt) throw new Error(`${failed.join(", ")} failed; will retry`);

  // 4) transcript embedding for semantic search (when enabled in settings)
  try {
    const semanticCfg = await getSetting(ws, "semantic_search");
    const semanticEnabled = (semanticCfg as { enabled?: boolean } | null)?.enabled ?? false;

    if (semanticEnabled) {
      const text = turnList.map((t) => `${t.role}: ${t.text}`).join("\n").slice(0, 8000);
      if (text.trim()) {
        if (!embeddingsClient) throw new Error("OPENAI_API_KEY not set; embeddings need OpenAI");
        const resp = await embeddingsClient.embeddings.create({ model: "text-embedding-3-small", input: text });
        await supabase.from("sessions").update({ transcript_embedding: resp.data[0].embedding }).eq("id", sessionId);
      }
    }
  } catch (err) {
    console.error("embedding failed:", err);
  }

  // Integration notifications — once per session, however often it is analysed.
  if (opts.silent || !(await claimAlert(sessionId))) return;
  try {
    await dispatchIntegrations(sessionId, ws);
  } catch (err) {
    console.error("alert dispatch failed:", err);
  }
}

/** Marks the session alerted; true only for the first caller. */
async function claimAlert(sessionId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("sessions")
    .update({ alerted_at: new Date().toISOString() })
    .eq("id", sessionId)
    .is("alerted_at", null)
    .select("id");
  if (error) throw new Error(`claim alert: ${error.message}`);
  return (data ?? []).length > 0;
}

/** Deno's DNS lookup for outbound checks; null when the runtime can't resolve. */
async function resolveHost(hostname: string): Promise<string[] | null> {
  const lookup = (type: "A" | "AAAA") =>
    Deno.resolveDns(hostname, type).catch((err) => {
      if (err instanceof Deno.errors.NotFound) return [] as string[];
      throw err;
    });
  try {
    return (await Promise.all([lookup("A"), lookup("AAAA")])).flat();
  } catch (err) {
    console.warn("DNS lookup unavailable, checking the URL only:", err);
    return null;
  }
}

async function postAlert(channel: string, url: string, body: unknown) {
  const sent = await postJsonOutbound(url, body, resolveHost);
  if (!sent.ok) console.error(`${channel} alert failed: ${sent.error}`);
}

/** A setting of the session's workspace (integrations, LiveKit, semantic search). */
/** A workspace setting with its secrets (kept in Vault) filled in; null when unset. */
async function getSetting(workspaceId: string, key: string) {
  const { data, error } = await supabase.rpc("read_workspace_setting", { p_workspace: workspaceId, p_key: key });
  if (error) throw new Error(`getSetting(${key}): ${error.message}`);
  return (data ?? null) as Record<string, unknown> | null;
}

/** "/{org}/{workspace}" for dashboard links. */
async function workspacePath(workspaceId: string): Promise<string | null> {
  const { data } = await supabase
    .from("workspaces")
    .select("slug, organizations!inner(slug)")
    .eq("id", workspaceId)
    .maybeSingle();
  const org = (data?.organizations as unknown as { slug: string } | null)?.slug;
  return data && org ? `/${org}/${data.slug}` : null;
}

function livekitLink(base: string, livekitSessionId: string) {
  const trimmed = base.replace(/\/$/, "").replace(/\/sessions(?:\/.*)?$/, "");
  return `${trimmed}/sessions/${livekitSessionId}`;
}

async function buildAlertContext(sessionId: string, ws: string) {
  const appBase = Deno.env.get("ARGUS_APP_URL")?.replace(/\/$/, "") ?? "";
  const [{ data: session }, { data: analyses }, { data: flags }, livekitCfg, profileCfg, wsPath] = await Promise.all([
    supabase.from("sessions").select("candidate_name, room_name, livekit_session_id, status, interview_type, started_at, duration_sec").eq("id", sessionId).single(),
    supabase.from("analyses").select("kind, verdict").eq("session_id", sessionId),
    supabase.from("flags").select("type, ts, data").eq("session_id", sessionId).order("ts"),
    getSetting(ws, "livekit_integration"),
    getSetting(ws, AGENT_PROFILE_KEY),
    workspacePath(ws),
  ]);

  const byKind: Record<string, any> = {};
  for (const a of analyses ?? []) byKind[a.kind] = a.verdict;

  const coverage = byKind["coverage_recheck"];
  const completion = byKind["completion"];
  const startedMs = session?.started_at ? new Date(session.started_at).getTime() : NaN;
  const secondsIn = (ts: string | null) => {
    const at = ts ? (new Date(ts).getTime() - startedMs) / 1000 : NaN;
    return Number.isFinite(at) ? at : null;
  };
  const proctoringFlags = (flags ?? []).filter((flag: any) =>
    typeof flag.type === "string" && flag.type.startsWith("vision_"),
  );
  const closedEarly = (flags ?? []).filter((flag: any) => flag.type === SIGNAL_FLAGS.closedEarly);
  const missed: string[] = Array.isArray(coverage?.missing) ? coverage.missing : [];

  const dashboardUrl = appBase && wsPath ? `${appBase}${wsPath}/sessions/${sessionId}` : null;
  const livekitBase = (livekitCfg as { dashboard_url?: string } | null)?.dashboard_url ?? "";
  const livekitSid = (session as { livekit_session_id?: string } | null)?.livekit_session_id;
  const livekitUrl = livekitBase && livekitSid ? livekitLink(livekitBase, livekitSid) : null;

  // Each reason, present only when it happened.
  const found = {
    // Missed questions on an abandoned session are expected; that one alerts as not completed.
    missedQuestions: completion?.cleanlyCompleted === true && missed.length ? { missing: missed } : null,
    closedEarly: closedEarly.length ? closedEarly.map((f: any) => ({ atSec: secondsIn(f.ts) })) : null,
    notCompleted: completion?.cleanlyCompleted === false ? { reason: String(completion?.reason ?? "unknown") } : null,
    proctoring: proctoringFlags.length
      ? proctoringFlags.map((f: any) => {
          const at = Number(f.data?.elapsed_interview_seconds);
          return { type: f.type as string, atSec: Number.isFinite(at) ? at : null };
        })
      : null,
  };

  return {
    /** The alert as one channel sees it: only the reasons that channel subscribes to; null when none happened. */
    alertFor(on: NotifyOn): Alert | null {
      const reasons = {
        coverage: on.missed_questions ? found.missedQuestions : null,
        closedEarly: on.closed_early ? found.closedEarly : null,
        notCompleted: on.abandoned ? found.notCompleted : null,
        proctoring: on.proctoring ? found.proctoring : null,
      };
      if (!Object.values(reasons).some(Boolean)) return null;
      return {
        ...reasons,
        name: session?.candidate_name ?? null,
        terms: resolveAgentProfile(profileCfg).terms,
        roomName: session?.room_name ?? "",
        status: session?.status ?? "unknown",
        interviewType: session?.interview_type ?? null,
        startedAt: session?.started_at ?? null,
        durationSec: session?.duration_sec ?? null,
        dashboardUrl,
        livekitUrl,
      };
    },
  };
}

async function sendResendEmail(to: string, subject: string, text: string) {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) return;
  const from = Deno.env.get("RESEND_FROM") ?? "Argus <onboarding@resend.dev>";
  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, text }),
  });
}

async function dispatchIntegrations(sessionId: string, ws: string) {
  const ctx = await buildAlertContext(sessionId, ws);
  const [slackCfg, emailCfg, webhookCfg] = await Promise.all([
    getSetting(ws, "slack_integration"),
    getSetting(ws, "email_integration"),
    getSetting(ws, "generic_webhook_integration"),
  ]);

  type Channel = { enabled?: boolean; notify_on?: unknown } | null;
  /** The channel's alert when it is on and subscribes to something that happened. */
  const alertOn = (cfg: Channel, dest: unknown) =>
    cfg?.enabled && dest ? ctx.alertFor(notifyOn(cfg.notify_on)) : null;

  const slack = slackCfg as (Channel & { webhook_url?: string }) | null;
  const slackAlert = alertOn(slack, slack?.webhook_url);
  if (slackAlert) await postAlert("slack", slack!.webhook_url!, alertSlack(slackAlert));

  const email = emailCfg as (Channel & { to?: string }) | null;
  const emailAlert = alertOn(email, email?.to);
  if (emailAlert) await sendResendEmail(email!.to!, alertSubject(emailAlert), alertText(emailAlert));

  const webhook = webhookCfg as (Channel & { url?: string }) | null;
  const webhookAlert = alertOn(webhook, webhook?.url);
  if (webhookAlert) await postAlert("webhook", webhook!.url!, alertWebhook(webhookAlert, sessionId));
}

function upsertAnalysis(sessionId: string, kind: string, verdict: unknown, model: string) {
  return supabase
    .from("analyses")
    .upsert(
      { session_id: sessionId, kind, verdict, model, status: "done", error: null },
      { onConflict: "session_id,kind" },
    );
}

function upsertAnalysisError(sessionId: string, kind: string, err: unknown) {
  return supabase
    .from("analyses")
    .upsert(
      { session_id: sessionId, kind, verdict: {}, status: "error", error: String(err) },
      { onConflict: "session_id,kind" },
    );
}

// ── queue drain ─────────────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  if (!isCronRequest(req)) return unauthorized();
  const { data: messages, error } = await supabase.rpc("read_analysis_jobs", {
    vt: VT,
    qty: BATCH,
  });
  if (error) {
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }

  let processed = 0;
  for (const m of messages ?? []) {
    const job = m.message as { sessionId: string; silent?: boolean };
    if (m.read_ct > MAX_ATTEMPTS) {
      console.error(`job ${m.msg_id} (session ${job.sessionId}) failed ${MAX_ATTEMPTS} times; archiving`);
      await supabase.rpc("archive_analysis_job", { msg_id: m.msg_id });
      continue;
    }
    try {
      await processJob(job.sessionId, { silent: job.silent === true, lastAttempt: m.read_ct >= MAX_ATTEMPTS });
      await supabase.rpc("delete_analysis_job", { msg_id: m.msg_id });
      processed++;
    } catch (err) {
      console.error("job failed, leaving for retry:", err);
      // Leave the message; visibility timeout will re-surface it.
    }
  }

  return new Response(JSON.stringify({ ok: true, processed }), {
    headers: { "content-type": "application/json" },
  });
});
