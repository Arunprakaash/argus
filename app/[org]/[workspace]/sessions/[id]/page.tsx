import { notFound } from "next/navigation";
import { getSessionDetail } from "@/lib/data";
import { displayName } from "@/lib/people";
import { requireWorkspace } from "@/lib/tenancy";
import SessionView from "@/components/SessionView";

export const dynamic = "force-dynamic";

export default async function SessionDetail({ params }: { params: Promise<{ org: string; workspace: string; id: string }> }) {
  const { org, workspace, id } = await params;
  const { viewer, ws } = await requireWorkspace(org, workspace);
  const d = await getSessionDetail(ws.id, id);
  if (!d) notFound();
  return <SessionView data={d} viewer={{ id: viewer.id, label: displayName(viewer) }} />;
}
