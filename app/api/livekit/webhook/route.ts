import { NextResponse } from "next/server";
import { webhookReceiver } from "@/lib/livekit";
import { db } from "@/lib/db";
import { enqueueAnalysis } from "@/lib/queue";
import { envCredentialsWorkspace } from "@/lib/tenancy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A Supabase result's error, thrown so the handler logs it. */
function check<T extends { error: { message: string } | null }>(label: string, res: T): T {
  if (res.error) throw new Error(`${label}: ${res.error.message}`);
  return res;
}

// LiveKit Cloud webhook receiver: room/participant/egress lifecycle.
// This stream is independent of the agent process, so we still learn final
// room state + egress file locations even if the agent crashes.
export async function POST(req: Request) {
  const body = await req.text();
  const authHeader = req.headers.get("Authorization") ?? "";

  let event;
  try {
    event = await webhookReceiver().receive(body, authHeader);
  } catch (err) {
    console.error("webhook verification failed:", err);
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  // Signed with the deployment's LiveKit keys, so it belongs to the workspace
  // those credentials deliver into.
  const ws = await envCredentialsWorkspace();
  if (!ws) return NextResponse.json({ ok: true, ignored: "no workspace for these credentials" });

  const supabase = db();
  const roomName = event.room?.name ?? event.egressInfo?.roomName;

  try {
    switch (event.event) {
      case "room_started": {
        if (!roomName) break;
        const livekitSessionId = event.room?.sid ?? null;
        // Create the session if ingest hasn't yet; never move an existing start time.
        check("room_started insert", await supabase.from("sessions").upsert(
          { workspace_id: ws, room_name: roomName, started_at: new Date().toISOString() },
          { onConflict: "workspace_id,room_name", ignoreDuplicates: true },
        ));
        if (livekitSessionId) {
          check("room_started sid", await supabase
            .from("sessions")
            .update({ livekit_session_id: livekitSessionId })
            .eq("workspace_id", ws)
            .eq("room_name", roomName)
            .is("livekit_session_id", null));
        }
        break;
      }

      case "room_finished": {
        if (!roomName) break;
        const livekitSessionId = event.room?.sid ?? null;
        const endedPatch: Record<string, unknown> = { ended_at: new Date().toISOString() };
        if (livekitSessionId) endedPatch.livekit_session_id = livekitSessionId;
        check("room_finished ended_at", await supabase
          .from("sessions")
          .update(endedPatch)
          .eq("workspace_id", ws)
          .eq("room_name", roomName)
          .is("ended_at", null));
        // The room is gone, so nothing is in progress any more. If the agent never
        // reported a close (crash, dropped final batch), end it as abandoned and
        // analyse it. A late completion-tool batch (see the workspace's agent
        // profile) still upgrades it to completed in ingest.
        check("room_finished reason", await supabase
          .from("sessions")
          .update({ completion_reason: "room_finished" })
          .eq("workspace_id", ws)
          .eq("room_name", roomName)
          .eq("status", "active")
          .is("completion_reason", null));
        const { data: ended } = check("room_finished status", await supabase
          .from("sessions")
          .update({ status: "abandoned" })
          .eq("workspace_id", ws)
          .eq("room_name", roomName)
          .eq("status", "active")
          .select("id"));
        for (const s of ended ?? []) await enqueueAnalysis({ sessionId: s.id as string, roomName });
        break;
      }

      default:
        break;
    }
  } catch (err) {
    console.error(`webhook handler error (${event.event}):`, err);
    // Return 200 so LiveKit doesn't hammer retries on our transient DB errors.
  }

  return NextResponse.json({ ok: true });
}
