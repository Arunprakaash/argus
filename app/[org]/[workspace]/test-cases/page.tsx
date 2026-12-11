import Link from "next/link";
import { fmtDate } from "@/lib/format";
import { displayName } from "@/lib/people";
import { peopleById } from "@/lib/people-db";
import { testCasesPath } from "@/lib/slug";
import { requireWorkspace } from "@/lib/tenancy";
import { listTestCases } from "@/lib/test-cases";
import { getRequestTimeZone } from "@/lib/tz-server";

export const dynamic = "force-dynamic";

export default async function TestCasesPage({ params }: { params: Promise<{ org: string; workspace: string }> }) {
  const { org, workspace } = await params;
  const { ws } = await requireWorkspace(org, workspace);
  const [cases, tz] = await Promise.all([listTestCases(ws.id), getRequestTimeZone()]);
  const people = await peopleById([...new Set(cases.flatMap((c) => (c.createdBy ? [c.createdBy] : [])))]);
  const savedBy = (id: string | null) => {
    const p = id ? people.get(id) : undefined;
    return p ? displayName(p) : "—";
  };

  return (
    <div className="content">
      <h1 className="page">Test cases</h1>
      <p className="sub">Calls kept to check the agent against: what happened, and what it should have done.</p>
      {cases.length === 0 ? (
        <div className="empty">No test cases yet. Open a session and choose <b>Save as test case</b>.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Name</th><th>What the agent should do</th><th>Saved by</th><th>Saved</th></tr>
            </thead>
            <tbody>
              {cases.map((c) => (
                <tr key={c.id}>
                  <td><Link className="tc-name" href={testCasesPath(ws.path, c.id)}>{c.name}</Link></td>
                  <td className="tc-expected">{c.expected || <span className="muted">—</span>}</td>
                  <td>{savedBy(c.createdBy)}</td>
                  <td className="muted">{fmtDate(c.createdAt, tz)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
