import * as z from "zod/v4";
import { defineTool, READ_ONLY } from "../define";
import { PERMISSIONS } from "../../permissions";
import { SessionId } from "../schemas";
import { signAudioRecording, signInterviewVideo, type SignedMedia } from "../../session-media";

const Media = z.object({ url: z.string(), expires_in_sec: z.number().int() }).nullable();
const toMedia = (m: SignedMedia | null) => (m ? { url: m.url, expires_in_sec: m.expiresInSec } : null);

// Only the session player calls this (visibility ["app"]): the links are
// short-lived and of no use to the model, so they stay out of its context.
export default defineTool({
  name: "get_session_media",
  title: "Session recording links",
  description: "Short-lived links to a session's interview video and audio recording, for the session player.",
  permission: PERMISSIONS.transcriptsRead,
  scope: "session",
  annotations: READ_ONLY,
  ui: { visibility: ["app"] },
  input: z.strictObject({ session_id: SessionId }),
  output: z.object({ video: Media, audio: Media }),
  async run({ session_id }, { ws }) {
    const [video, audio] = await Promise.all([signInterviewVideo(ws.id, session_id), signAudioRecording(ws.id, session_id)]);
    return {
      summary: video || audio ? "Recording links for the player." : "This session has no recording.",
      data: { video: toMedia(video), audio: toMedia(audio) },
      sessionId: session_id,
    };
  },
});
