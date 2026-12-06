import { notFound } from "next/navigation";
import { getSessionDetail } from "@/lib/data";
import type { Mentionable } from "@/lib/mentions";
import { displayName } from "@/lib/people";
import { workspacePeople } from "@/lib/people-db";
import { requireWorkspace } from "@/lib/tenancy";
import SessionView from "@/components/SessionView";

export const dynamic = "force-dynamic";

export default async function SessionDetail({ params }: { params: Promise<{ org: string; workspace: string; id: string }> }) {
  const { org, workspace, id } = await params;
  const { viewer, ws } = await requireWorkspace(org, workspace);
  const [d, people] = await Promise.all([getSessionDetail(ws.id, id), workspacePeople(ws)]);
  if (!d) notFound();
  // Who a note can @mention: everyone who can open this workspace, but you.
  const mentionable: Mentionable[] = [...people.values()]
    .filter((p) => p.id !== viewer.id)
    .map((p) => ({ id: p.id, name: displayName(p), email: p.email, avatarUrl: p.avatarUrl }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return <SessionView data={d} viewer={{ id: viewer.id, label: displayName(viewer) }} people={mentionable} />;
}
