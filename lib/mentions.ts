// @mentions in session notes. Stored in the note text as <@user-id> tokens and
// shown with the person's current name, so a rename never breaks one. The
// composer shows "@Name" while typing and turns it into a token on send.
// Client-safe (no server imports).

export type Mentionable = { id: string; name: string; email: string; avatarUrl: string | null };

const TOKEN = /<@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})>/g;

/** Distinct user ids mentioned in a note. */
export function mentionIds(body: string): string[] {
  return [...new Set([...body.matchAll(TOKEN)].map((m) => m[1]))];
}

/** Text and mentions in order, for rendering. */
export function mentionParts(body: string): (string | { id: string })[] {
  const parts: (string | { id: string })[] = [];
  let last = 0;
  for (const m of body.matchAll(TOKEN)) {
    if (m.index > last) parts.push(body.slice(last, m.index));
    parts.push({ id: m[1] });
    last = m.index + m[0].length;
  }
  if (last < body.length) parts.push(body.slice(last));
  return parts;
}

/** Plain text with "@Name" for each mention (emails, exports, MCP). */
export function mentionText(body: string, nameOf: (id: string) => string | undefined): string {
  return body.replace(TOKEN, (_, id: string) => `@${nameOf(id) ?? "someone"}`);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "@Name" typed in the composer → tokens, for the people picked from the list. */
export function toMentionTokens(text: string, picked: { id: string; name: string }[]): string {
  // Longest names first, so "@Ann Lee" wins over "@Ann".
  return [...picked]
    .sort((a, b) => b.name.length - a.name.length)
    .reduce((t, p) => t.replace(new RegExp(`@${escape(p.name)}(?![\\p{L}\\p{N}_])`, "gu"), `<@${p.id}>`), text);
}

/** The "@query" being typed just before the caret, if any. */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const m = /(^|\s)@([^\s@<>]{0,40})$/.exec(text.slice(0, caret));
  return m ? { start: caret - m[2].length - 1, query: m[2] } : null;
}

/** People matching a query: name words or email start with it. */
export function matchPeople(people: Mentionable[], query: string, limit = 6): Mentionable[] {
  const q = query.toLowerCase();
  return people
    .filter((p) => !q || p.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)) || p.name.toLowerCase().startsWith(q) || p.email.toLowerCase().startsWith(q))
    .slice(0, limit);
}
