// Supabase Edge Function (Deno) — analysis worker.
// Invoked by enqueue_analysis and a pg_cron safety net (net.http_post with the
// CRON_SECRET bearer, see _shared/cron-auth.ts). Drains the `analysis_jobs`
// pgmq queue and runs LLM analyses against stored session data. A job that keeps
// failing is archived after MAX_ATTEMPTS reads instead of retrying forever.
//
// Secrets (set via the Management API, see DEPLOY.md):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (auto-provided)
//   CRON_SECRET      the bearer callers must send
//   LLM_API_KEY      chat-completions key (falls back to OPENAI_API_KEY)
//   LLM_BASE_URL     OpenAI-compatible endpoint, e.g. https://api.groq.com/openai/v1
//                    (unset = OpenAI)
//   ANALYSIS_MODEL / ANALYSIS_MODEL_HARD   coverage + issue-detection models
//   ANALYSIS_BATCH   sessions per invocation (default 3; keeps Groq's free
//                    per-minute token cap and the function wall clock happy)
//   OPENAI_API_KEY   only for transcript embeddings (semantic search)
//   RESEND_API_KEY, RESEND_FROM (optional), ARGUS_APP_URL (dashboard links in alerts)

import { createClient } from "npm:@supabase/supabase-js@2";
import OpenAI from "npm:openai@4";
import {
  AGENT_PROFILE_KEY,
  issueDetectionPrompt,
  coveragePrompt,
  judgeFoundMissing,
  resolveAgentProfile,
  type AgentProfile,
} from "../_shared/agent-profile.ts";
import { alertSlack, alertSubject, alertText, alertWebhook, type Alert } from "../_shared/alert.ts";
import { isCronRequest, unauthorized } from "../_shared/cron-auth.ts";
import { allRows } from "../_shared/db-pages.ts";
import { postJsonOutbound } from "../_shared/outbound.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY") ?? "";
const LLM_API_KEY = Deno.env.get("LLM_API_KEY") || OPENAI_API_KEY;
const LLM_BASE_URL = Deno.env.get("LLM_BASE_URL") || undefined;
const MODEL = Deno.env.get("ANALYSIS_MODEL") ?? "gpt-4o-mini";
const MODEL_HARD = Deno.env.get("ANALYSIS_MODEL_HARD") ?? "gpt-4o";

const BATCH = Number(Deno.env.get("ANALYSIS_BATCH") ?? 3); // jobs per invocation
const VT = 300; // visibility timeout seconds (> worst-case processing incl. 429 backoff)
// Reads of one job before it is archived as failed (each read is one attempt).
const MAX_ATTEMPTS = 5;

// Issue detection sends the full transcript in one request. Groq's free tier caps
// each model at 8k tokens/minute, so very long transcripts (~1% of sessions) are
// trimmed to their opening and closing parts instead of failing outright.
const MAX_TRANSCRIPT_CHARS = 20_000;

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
  const out = await askJson<{ asked: boolean }>(MODEL, system, user);
  return Boolean(out.asked);
}

// ── analyses ────────────────────────────────────────────────────────────────────
type Turn = { role: string; text: string; ts: string };

/** Everything the agent said, numbered. */
function agentMessages(turns: Turn[]): string {
  return turns
    .filter((t) => t.role === "assistant" && t.text.trim())
    .map((t, i) => `[${i + 1}] ${t.text.trim()}`)
    .join("\n\n");
}

function fullTranscript(turns: Turn[]): { text: string; truncated: boolean } {
  const text = turns.map((t) => `${t.role}: ${t.text}`).join("\n");
  if (text.length <= MAX_TRANSCRIPT_CHARS) return { text, truncated: false };
  const head = Math.floor(MAX_TRANSCRIPT_CHARS * 0.6);
  const tail = MAX_TRANSCRIPT_CHARS - head;
  return {
    text: `${text.slice(0, head)}\n\n[... middle of transcript omitted for length ...]\n\n${text.slice(-tail)}`,
    truncated: true,
  };
}

/** Every tool call in the session, paired with its output. */
function toolCalls(events: Array<{ type: string; payload: any }>): Array<{ name: string; output: unknown }> {
  return events
    .filter((e) => e.type === "function_tools_executed")
    .flatMap((e) => {
      const calls = e.payload?.function_calls ?? [];
      const outputs = e.payload?.function_call_outputs ?? [];
      return calls.map((c: any, i: number) => ({ name: String(c?.name ?? ""), output: outputs[i] }));
    });
}

async function runCoverageRecheck(
  profile: AgentProfile,
  fixedQuestions: string[],
  turns: Turn[],
  events: Array<{ type: string; payload: any }>,
) {
  const transcript = agentMessages(turns);
  // Sequential on purpose: parallel bursts trip per-minute token limits.
  const results: Array<{ q: string; asked: boolean }> = [];
  for (const q of fixedQuestions) {
    results.push({ q, asked: await judgeQuestionAsked(profile, q, transcript) });
  }
  const missing = results.filter((r) => !r.asked).map((r) => r.q);
  const ourMissingDetected = missing.length > 0;
  const agentMissing = judgeFoundMissing(profile, toolCalls(events));
  return {
    missing,
    ourMissingDetected,
    agentDetectedMissing: agentMissing,
    // null agentMissing = no agent judge, or the agent never ran it (e.g. dropout)
    agreesWithAgent: agentMissing === null ? null : agentMissing === ourMissingDetected,
  };
}

async function runIssueDetection(profile: AgentProfile, fixedQuestions: string[], turns: Turn[]) {
  const transcript = fullTranscript(turns);
  const { system, user } = issueDetectionPrompt(profile, fixedQuestions, transcript.text);
  const out = await askJson<{ findings: Array<{ category: string; severity: string; evidence: string }> }>(
    MODEL_HARD,
    system,
    user,
  );
  return transcript.truncated ? { ...out, truncated: true } : out;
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
      supabase.from("transcript_turns").select("role, text, ts").eq("session_id", sessionId)
        .order("ts").order("id").range(from, to)),
    allRows<{ type: string; payload: any }>("events", (from, to) =>
      supabase.from("events").select("type, payload").eq("session_id", sessionId)
        .eq("type", "function_tools_executed").order("ts").order("id").range(from, to)),
  ]);
  const fixedQuestions: string[] = (session.fixed_questions ?? []) as string[];
  const profile = resolveAgentProfile(await getSetting(ws, AGENT_PROFILE_KEY));

  const writes: Array<PromiseLike<{ error: { message: string } | null }>> = [];
  const failed: string[] = [];

  // 1) coverage re-check + judge-correctness (when the profile checks coverage)
  if (profile.coverage) {
    try {
      const verdict = await runCoverageRecheck(profile, fixedQuestions, turnList, evs);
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

  // 3) issue detection
  try {
    const issues = await runIssueDetection(profile, fixedQuestions, turnList);
    writes.push(upsertAnalysis(sessionId, "issue_detection", issues, MODEL_HARD));
  } catch (err) {
    writes.push(upsertAnalysisError(sessionId, "issue_detection", err));
    failed.push("issue_detection");
  }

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

type NotifyOn = {
  issues?: boolean;
  judge_disagree?: boolean;
  abandoned?: boolean;
  proctoring?: boolean;
};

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
  const issues = byKind["issue_detection"];
  const completion = byKind["completion"];
  const proctoringFlags = (flags ?? []).filter((flag: any) =>
    typeof flag.type === "string" && flag.type.startsWith("vision_"),
  );

  const dashboardUrl = appBase && wsPath ? `${appBase}${wsPath}/sessions/${sessionId}` : null;
  const livekitBase = (livekitCfg as { dashboard_url?: string } | null)?.dashboard_url ?? "";
  const livekitSid = (session as { livekit_session_id?: string } | null)?.livekit_session_id;
  const livekitUrl = livekitBase && livekitSid ? livekitLink(livekitBase, livekitSid) : null;

  // Each reason, present only when it happened.
  const found = {
    issues: (issues?.findings?.length ?? 0) > 0 ? (issues.findings as Alert["issues"]) : null,
    coverage: coverage?.agreesWithAgent === false ? { missing: (coverage?.missing ?? []) as string[] } : null,
    notCompleted: completion?.cleanlyCompleted === false ? { reason: String(completion?.reason ?? "unknown") } : null,
    proctoring: proctoringFlags.length
      ? proctoringFlags.map((f: any) => {
          const at = Number(f.data?.elapsed_interview_seconds);
          return { type: f.type as string, atSec: Number.isFinite(at) ? at : null };
        })
      : null,
  };

  return {
    shouldNotifyFor(notifyOn: NotifyOn) {
      return Boolean(
        (notifyOn.issues && found.issues) ||
        (notifyOn.judge_disagree && found.coverage) ||
        (notifyOn.abandoned && found.notCompleted) ||
        (notifyOn.proctoring !== false && found.proctoring),
      );
    },
    /** The alert as one channel sees it: only the reasons that channel subscribes to. */
    alertFor(notifyOn: NotifyOn): Alert {
      return {
        name: session?.candidate_name ?? null,
        terms: resolveAgentProfile(profileCfg).terms,
        roomName: session?.room_name ?? "",
        status: session?.status ?? "unknown",
        interviewType: session?.interview_type ?? null,
        startedAt: session?.started_at ?? null,
        durationSec: session?.duration_sec ?? null,
        issues: notifyOn.issues ? found.issues : null,
        coverage: notifyOn.judge_disagree ? found.coverage : null,
        notCompleted: notifyOn.abandoned ? found.notCompleted : null,
        proctoring: notifyOn.proctoring !== false ? found.proctoring : null,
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

  const slack = slackCfg as { webhook_url?: string; enabled?: boolean; notify_on?: NotifyOn } | null;
  if (slack?.enabled && slack.webhook_url && ctx.shouldNotifyFor(slack.notify_on ?? {})) {
    await postAlert("slack", slack.webhook_url, alertSlack(ctx.alertFor(slack.notify_on ?? {})));
  }

  const email = emailCfg as { enabled?: boolean; to?: string; notify_on?: NotifyOn } | null;
  if (email?.enabled && email.to && ctx.shouldNotifyFor(email.notify_on ?? {})) {
    const alert = ctx.alertFor(email.notify_on ?? {});
    await sendResendEmail(email.to, alertSubject(alert), alertText(alert));
  }

  const webhook = webhookCfg as { enabled?: boolean; url?: string; notify_on?: NotifyOn } | null;
  if (webhook?.enabled && webhook.url && ctx.shouldNotifyFor(webhook.notify_on ?? {})) {
    await postAlert("webhook", webhook.url, alertWebhook(ctx.alertFor(webhook.notify_on ?? {}), sessionId));
  }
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
