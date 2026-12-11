import { notFound } from "next/navigation";
import { isUuid } from "@/lib/ids";
import { PERMISSIONS } from "@/lib/permissions";
import { displayName } from "@/lib/people";
import { peopleById } from "@/lib/people-db";
import { can, requireWorkspace } from "@/lib/tenancy";
import { getTestCase } from "@/lib/test-cases";
import TestCaseView from "./TestCaseView";

export const dynamic = "force-dynamic";

export default async function TestCasePage({ params }: { params: Promise<{ org: string; workspace: string; id: string }> }) {
  const { org, workspace, id } = await params;
  if (!isUuid(id)) notFound();
  const { viewer, ws } = await requireWorkspace(org, workspace);
  const tc = await getTestCase(ws.id, id);
  if (!tc) notFound();
  const author = tc.createdBy ? (await peopleById([tc.createdBy])).get(tc.createdBy) : undefined;
  const canDelete = can(ws, PERMISSIONS.workspaceManage) || (can(ws, PERMISSIONS.notesWrite) && tc.createdBy === viewer.id);
  return <TestCaseView testCase={tc} savedBy={author ? displayName(author) : null} canDelete={canDelete} />;
}
