import { db } from "./db";
import { env } from "./env";
import { mentionChip, renderEmailCard, lines } from "./email-card";
import { mentionParts, mentionText } from "./mentions";
import { sendResendEmail } from "./notifications";
import { displayName, initials } from "./people";
import type { Person } from "./people-db";

// Server side of @mentions: one inbox row per person mentioned, and an email
// when Resend is configured.

/** Link to a note; the session page scrolls to it and highlights it. */
export const noteHref = (wsPath: string, sessionId: string, noteId: string) => `${wsPath}/sessions/${sessionId}?note=${noteId}`;

/** Inbox rows for the people a note mentions (never the author). */
export async function recordMentions(note: { id: string; workspaceId: string; authorId: string }, userIds: string[]) {
  const rows = userIds
    .filter((id) => id !== note.authorId)
    .map((user_id) => ({ annotation_id: note.id, workspace_id: note.workspaceId, user_id, actor_id: note.authorId }));
  if (!rows.length) return [];
  const { error } = await db().from("note_mentions").upsert(rows, { onConflict: "annotation_id,user_id", ignoreDuplicates: true });
  if (error) throw new Error(`recordMentions: ${error.message}`);
  return rows.map((r) => r.user_id);
}

/** Email each mentioned person a quote of the note and a link to it. */
export async function emailMentions(opts: {
  userIds: string[];
  people: Map<string, Person>;
  actor: string;
  body: string;
  sessionId: string;
  noteId: string;
  ws: { name: string; path: string };
}) {
  if (!process.env.RESEND_API_KEY || !opts.userIds.length) return;
  const { data: s } = await db().from("sessions").select("candidate_name, room_name").eq("id", opts.sessionId).maybeSingle();
  const session = (s?.candidate_name as string | null) || (s?.room_name as string | null) || "a session";
  const name = (id: string) => { const p = opts.people.get(id); return p ? displayName(p) : undefined; };
  const quote = mentionText(opts.body, name).split("\n").map((l) => `> ${l}`).join("\n");
  const link = `${env.appUrl()}${noteHref(opts.ws.path, opts.sessionId, opts.noteId)}`;
  const subject = `${opts.actor} mentioned you on ${session}`;
  const text = [`${opts.actor} mentioned you on ${session} in ${opts.ws.name}:`, "", quote, "", `Open the thread: ${link}`].join("\n");

  const results = await Promise.allSettled(opts.userIds.map((id) => {
    const to = opts.people.get(id)?.email;
    if (!to) return Promise.resolve();
    const html = renderEmailCard({
      preheader: mentionText(opts.body, name).replace(/\s+/g, " ").slice(0, 140),
      actor: { name: opts.actor, initials: initials({ name: opts.actor }) },
      title: `${opts.actor} mentioned you`,
      strong: [opts.actor],
      context: `${session} · ${opts.ws.name}`,
      quote: {
        html: mentionParts(opts.body)
          .map((part) => (typeof part === "string" ? lines(part).html : mentionChip(name(part.id) ?? "someone", part.id === id).html))
          .join(""),
      },
      cta: { label: "Open thread", url: link },
      footer: `You're getting this because ${opts.actor} mentioned you in a note on Argus.`,
    });
    return sendResendEmail(to, subject, text, html);
  }));
  for (const r of results) if (r.status === "rejected") console.error("mention email:", r.reason);
}
