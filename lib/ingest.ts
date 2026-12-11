import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EventEnvelope } from "./schema";
import { completionSucceeded, flagTypeFor, isCompletionCall, type AgentProfile } from "./agent-profile";
import { getAgentProfile } from "./settings";
import { enqueueAnalysis } from "./queue";
import type { WorkspaceId } from "./tenancy";

// High-frequency, low-value events: consumed for rollups but not stored as rows.
const NOISE_EVENT_TYPES = new Set([
  "metrics_collected",
  "session_usage_updated",
  "speech_created",
  "overlapping_speech",
]);

const VISION_EVENT_TO_FLAG_TYPE: Record<string, string> = {
  vision_no_video_track: "vision_no_video_track",
  vision_no_face_detected: "vision_no_face_detected",
  vision_multiple_faces: "vision_multiple_faces",
  vision_device_detected: "vision_device_detected",
  // Kept for older proctors / historical events
  vision_mobile_device_detected: "vision_mobile_device_detected",
  vision_cellphone_detected: "vision_cellphone_detected",
  vision_laptop_detected: "vision_laptop_detected",
};

// Map LiveKit CloseReason → our session.status + whether the interview finished cleanly.
function statusFromCloseReason(reason: unknown): "completed" | "abandoned" | "error" {
  switch (reason) {
    case "task_completed":
      return "completed";
    case "error":
      return "error";
    default:
      // participant_disconnected | user_initiated | job_shutdown
      return "abandoned";
  }
}

// Pull plain text out of a serialized ChatMessage content (string | list of parts).
function extractText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => (typeof p === "string" ? p : ((p as { text?: string })?.text ?? "")))
      .filter(Boolean)
      .join(" ")
      .trim();
  }
  return "";
}

// A retried batch must not duplicate rows. Events carry no id of their own, so each
// row stores a hash of the event's content; (session_id, dedupe_key) is unique.
const DEDUPE_CONFLICT = "session_id,dedupe_key";

function eventKey(e: EventEnvelope): string {
  return createHash("sha256").update(JSON.stringify([e.source, e.type, e.ts, e.data])).digest("hex").slice(0, 32);
}

type SessionRow = { id: string; status: string; completionReason: string | null };

async function ensureSession(
  db: SupabaseClient,
  ws: WorkspaceId,
  roomName: string,
  firstTs: string,
  meta?: EventEnvelope["meta"],
): Promise<SessionRow> {
  const patch: Record<string, unknown> = { workspace_id: ws, room_name: roomName };
  if (meta) {
    if (meta.candidateName) patch.candidate_name = meta.candidateName;
    if (meta.agentName) patch.agent_name = meta.agentName;
    if (meta.interviewType) patch.interview_type = meta.interviewType;
    if (meta.fixedQuestions) patch.fixed_questions = meta.fixedQuestions;
    if (meta.livekitSessionId && /^RM_/.test(meta.livekitSessionId)) {
      patch.livekit_session_id = meta.livekitSessionId;
    }
    if (meta.raw) patch.metadata = meta.raw;
  }

  const { data, error } = await db
    .from("sessions")
    .upsert(patch, { onConflict: "workspace_id,room_name" })
    .select("id, status, started_at, completion_reason")
    .single();
  if (error) throw new Error(`ensureSession: ${error.message}`);

  // Backfill started_at if not yet set.
  if (data && !(data as { started_at: string | null }).started_at) {
    await db.from("sessions").update({ started_at: firstTs }).eq("id", data.id);
  }
  return {
    id: data.id as string,
    status: data.status as string,
    completionReason: (data as { completion_reason: string | null }).completion_reason,
  };
}

export type IngestResult = { sessionId: string; events: number; completed: boolean };

// Process a validated batch of events. All events in a batch share one room,
// in the workspace the ingest credential belongs to.
export async function processBatch(
  db: SupabaseClient,
  ws: WorkspaceId,
  events: EventEnvelope[],
): Promise<IngestResult> {
  const roomName = events[0].roomName;
  const meta = events.find((e) => e.meta)?.meta;
  const session = await ensureSession(db, ws, roomName, events[0].ts, meta);
  const sessionId = session.id;

  // 1) Append-only event log — excluding high-frequency noise that would bloat
  // the DB (these are still consumed below for the metrics rollup, just not stored
  // as individual rows). Keeps ~dozens of meaningful rows/interview instead of 1000+.
  const eventRows = events
    .filter((e) => !NOISE_EVENT_TYPES.has(e.type))
    .map((e) => ({
      session_id: sessionId,
      workspace_id: ws,
      dedupe_key: eventKey(e),
      source: e.source,
      type: e.type,
      ts: e.ts,
      payload: e.data,
    }));
  if (eventRows.length) {
    const { error } = await db.from("events").upsert(eventRows, { onConflict: DEDUPE_CONFLICT, ignoreDuplicates: true });
    if (error) throw new Error(`insert events: ${error.message}`);
  }

  // 2) Derived rows + session rollups.
  const turns: Record<string, unknown>[] = [];
  const flags: Record<string, unknown>[] = [];
  const sessionPatch: Record<string, unknown> = {};
  let completeSucceeded = false;
  // Loaded only when a batch carries tool calls (most batches don't).
  let profile: AgentProfile | undefined;
  let closeReason: unknown = undefined;
  let endedAt: string | undefined;

  for (const e of events) {
    if (e.source === "vision_proctor") {
      const flagType = VISION_EVENT_TO_FLAG_TYPE[e.type];
      if (flagType) {
        flags.push({
          session_id: sessionId,
          workspace_id: ws,
          dedupe_key: eventKey(e),
          type: flagType,
          ts: e.ts,
          data: e.data,
        });
      }
      continue;
    }

    switch (e.type) {
      case "conversation_item_added": {
        const item = (e.data.item ?? {}) as Record<string, unknown>;
        if (item.type && item.type !== "message") break;
        const role = String(item.role ?? "");
        if (!role) break;
        turns.push({
          session_id: sessionId,
          workspace_id: ws,
          item_id: (item.id as string) ?? null,
          role,
          text: extractText(item.content),
          ts: ((item.extra as Record<string, unknown>)?.timestamp as string) ?? e.ts,
          interrupted: Boolean(item.interrupted),
          metrics: (item.metrics as Record<string, unknown>) ?? {},
        });
        break;
      }
      case "function_tools_executed": {
        profile ??= await getAgentProfile(ws);
        const calls = (e.data.function_calls ?? []) as Array<Record<string, unknown>>;
        const outputs = (e.data.function_call_outputs ?? []) as Array<unknown>;
        calls.forEach((call, i) => {
          const name = String(call.name ?? "");
          if (isCompletionCall(profile!, name)) {
            // Completed unless the tool's reply sends the agent back (e.g. to unasked questions).
            if (completionSucceeded(profile!, name, outputs[i])) completeSucceeded = true;
            return;
          }
          const flagType = flagTypeFor(profile!, name);
          if (!flagType) return;
          flags.push({
            session_id: sessionId,
            workspace_id: ws,
            dedupe_key: `${eventKey(e)}:${i}`,
            type: flagType,
            ts: e.ts,
            data: { arguments: call.arguments ?? null, output: outputs[i] ?? null },
          });
        });
        break;
      }
      case "metrics_collected":
      case "session_usage_updated": {
        // Roll the latest usage snapshot onto the session (not stored as rows).
        const usage = (e.data.usage ?? e.data.metrics ?? {}) as Record<string, unknown>;
        if (Object.keys(usage).length) sessionPatch.metrics = usage;
        break;
      }
      case "close": {
        closeReason = e.data.reason;
        endedAt = e.ts;
        break;
      }
    }
  }

  if (turns.length) {
    const { error } = await db
      .from("transcript_turns")
      .upsert(turns, { onConflict: "session_id,item_id", ignoreDuplicates: true });
    if (error) throw new Error(`upsert turns: ${error.message}`);
  }
  if (flags.length) {
    const { error } = await db.from("flags").upsert(flags, { onConflict: DEDUPE_CONFLICT, ignoreDuplicates: true });
    if (error) throw new Error(`insert flags: ${error.message}`);
  }

  // Completion: when the profile names a completion tool, its successful call is the
  // authoritative "finished cleanly" signal — the close event's CloseReason is
  // usually user_initiated/job_shutdown even on a normal finish.
  if (completeSucceeded) {
    sessionPatch.status = "completed";
    sessionPatch.completion_reason = profile?.completion?.tool;
  } else if (closeReason !== undefined && session.status !== "completed") {
    // A completed session keeps its completion reason; the close that follows a
    // clean finish usually says user_initiated or job_shutdown.
    sessionPatch.completion_reason = String(closeReason);
  }
  if (endedAt) sessionPatch.ended_at = endedAt;

  // The stale sweeper (close_stale_sessions) ended this session after a long
  // silence, but the agent is evidently still running — bring it back to live.
  if (
    !completeSucceeded &&
    closeReason === undefined &&
    session.status === "abandoned" &&
    session.completionReason === "stale_no_activity"
  ) {
    sessionPatch.status = "active";
    sessionPatch.completion_reason = null;
    sessionPatch.ended_at = null;
  }

  if (Object.keys(sessionPatch).length) {
    const { error } = await db.from("sessions").update(sessionPatch).eq("id", sessionId);
    if (error) throw new Error(`update session: ${error.message}`);
  }

  // Dropped interview → terminal status, but never downgrade a session already
  // marked completed (possibly by an earlier batch).
  // A clean `task_completed` close may also upgrade a session the LiveKit webhook
  // or the stale sweeper already marked abandoned (events can arrive late).
  if (!completeSucceeded && closeReason !== undefined) {
    const next = statusFromCloseReason(closeReason);
    await db
      .from("sessions")
      .update({ status: next })
      .eq("id", sessionId)
      .in("status", next === "completed" ? ["active", "abandoned"] : ["active"]);
  }

  // 3) On end (clean completion or drop), enqueue analysis (best-effort).
  const ended = completeSucceeded || closeReason !== undefined;
  if (ended) {
    try {
      await enqueueAnalysis({ sessionId, roomName });
    } catch (err) {
      console.error("enqueueAnalysis failed (non-fatal):", err);
    }
  }

  return { sessionId, events: events.length, completed: ended };
}
