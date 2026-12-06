import { db } from "./db";
import { mentionIds, mentionText } from "./mentions";
import { noteHref } from "./mention-notify";
import { displayName } from "./people";
import { peopleById } from "./people-db";
import type { Access, Viewer } from "./tenancy";

// The signed-in person's inbox: notes that @mention them, newest first, only
// from workspaces they can still open.

export const INBOX_LIMIT = 30;

export type InboxItem = {
  id: string;
  read: boolean;
  createdAt: string;
  actor: { name: string; avatarUrl: string | null };
  text: string;
  session: string;
  workspace: string;
  href: string;
};

export type Inbox = { items: InboxItem[]; unread: number };

type Row = {
  id: string;
  workspace_id: string;
  actor_id: string | null;
  created_at: string;
  read_at: string | null;
  annotations: { id: string; note: string; session_id: string; sessions: { candidate_name: string | null; room_name: string | null } | null } | null;
};

export async function getInbox(viewer: Viewer, access: Access): Promise<Inbox> {
  const workspaces = new Map(access.workspaces.map((w) => [w.id as string, w]));
  if (!workspaces.size) return { items: [], unread: 0 };
  const ids = [...workspaces.keys()];

  const [list, unread] = await Promise.all([
    db().from("note_mentions")
      .select("id, workspace_id, actor_id, created_at, read_at, annotations!inner(id, note, session_id, sessions(candidate_name, room_name))")
      .eq("user_id", viewer.id).in("workspace_id", ids)
      .order("created_at", { ascending: false }).limit(INBOX_LIMIT),
    db().from("note_mentions").select("id", { count: "exact", head: true })
      .eq("user_id", viewer.id).in("workspace_id", ids).is("read_at", null),
  ]);
  if (list.error) throw new Error(`getInbox: ${list.error.message}`);
  if (unread.error) throw new Error(`getInbox unread: ${unread.error.message}`);

  const rows = (list.data ?? []) as unknown as Row[];
  const people = await peopleById([...new Set(rows.flatMap((r) => [r.actor_id, ...mentionIds(r.annotations?.note ?? "")]).filter((x): x is string => !!x))]);
  const nameOf = (id: string) => { const p = people.get(id); return p ? displayName(p) : undefined; };

  const items = rows.flatMap((r): InboxItem[] => {
    const note = r.annotations;
    const ws = workspaces.get(r.workspace_id);
    if (!note || !ws) return [];
    const actor = r.actor_id ? people.get(r.actor_id) : undefined;
    return [{
      id: r.id,
      read: r.read_at !== null,
      createdAt: r.created_at,
      actor: { name: actor ? displayName(actor) : "Someone", avatarUrl: actor?.avatarUrl ?? null },
      text: mentionText(note.note, nameOf),
      session: note.sessions?.candidate_name || note.sessions?.room_name || "Session",
      workspace: ws.name,
      href: noteHref(ws.path, note.session_id, note.id),
    }];
  });
  return { items, unread: unread.count ?? 0 };
}

/** Mark some (or all) of the viewer's mentions read. */
export async function markInboxRead(viewer: Viewer, ids: string[] | "all") {
  let q = db().from("note_mentions").update({ read_at: new Date().toISOString() }).eq("user_id", viewer.id).is("read_at", null);
  if (ids !== "all") q = q.in("id", ids);
  const { error } = await q;
  if (error) throw new Error(`markInboxRead: ${error.message}`);
}
