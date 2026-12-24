import { db } from "./db";
import { env } from "./env";
import { RecordingBucketMismatchError, RecordingNotFoundError, signInterviewRecording } from "./interview-recording";
import type { WorkspaceId } from "./tenancy";

// Short-lived links to a session's recordings. The raw bucket objects are never
// exposed; each link lasts AUDIO_LINK_SEC (audio) or the interview signer's window.

const AUDIO_LINK_SEC = 600;

export type SignedMedia = { url: string; expiresInSec: number };

/** The session's latest audio recording from Argus storage, or null when it has none. Throws on a storage error. */
export async function signAudioRecording(ws: WorkspaceId, sessionId: string): Promise<SignedMedia | null> {
  const supabase = db();
  const { data: rec, error } = await supabase
    .from("recordings")
    .select("bucket_key")
    .eq("session_id", sessionId)
    .eq("workspace_id", ws)
    .eq("kind", "audio")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`recording lookup failed: ${error.message}`);
  if (!rec) return null;

  const { data, error: signErr } = await supabase.storage.from(env.recordingsBucket()).createSignedUrl(rec.bucket_key, AUDIO_LINK_SEC);
  if (signErr || !data) throw new Error(`recording signing failed: ${signErr?.message ?? "no url"}`);
  return { url: data.signedUrl, expiresInSec: AUDIO_LINK_SEC };
}

/** The interview video from the workspace's own bucket, or null when the session has none or it's outside that bucket. */
export async function signInterviewVideo(ws: WorkspaceId, sessionId: string): Promise<SignedMedia | null> {
  const { data: session, error } = await db().from("sessions").select("metadata").eq("id", sessionId).eq("workspace_id", ws).maybeSingle();
  if (error) throw new Error(`session lookup failed: ${error.message}`);
  if (!session) return null;
  try {
    return await signInterviewRecording(ws, session.metadata);
  } catch (e) {
    if (e instanceof RecordingNotFoundError || e instanceof RecordingBucketMismatchError) return null;
    throw e;
  }
}
