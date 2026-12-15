import { parseIssueFilter } from "@/lib/issues";
import { listSessions, getDashboardStats, getResponseTimeStats } from "@/lib/data";
import { PAGE_SIZE } from "@/lib/paging";
import { getAgentProfile, getSemanticSearchSettings } from "@/lib/settings";
import { showTestCalls } from "@/lib/test-calls";
import SessionsFilter from "@/components/SessionsFilter";
import LiveIndicator from "@/components/LiveIndicator";
import DashboardStrip from "@/components/DashboardStrip";
import { fmtDuration } from "@/lib/format";
import { Suspense } from "react";
import { getRequestTimeZone } from "@/lib/tz-server";
import { requireWorkspace } from "@/lib/tenancy";
import { rangeFilter, rangeQuery } from "@/lib/tz";
import type { SessionFilters } from "@/lib/saved-views-shape";

export const dynamic = "force-dynamic";

export default async function SessionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ org: string; workspace: string }>;
  searchParams: Promise<SessionFilters & { page?: string }>;
}) {
  const [{ org, workspace }, sp] = await Promise.all([params, searchParams]);
  const { page: pageParam, q, status } = sp;
  const issue = parseIssueFilter(sp.issue);
  const { ws } = await requireWorkspace(org, workspace);
  const page = Math.max(1, Number(pageParam ?? 1));
  const { testCallers } = await getAgentProfile(ws.id);
  const excludeCallers = showTestCalls(sp) ? undefined : testCallers;

  const tz = await getRequestTimeZone();
  const range = rangeFilter(sp, tz, "all");

  const [{ sessions, total }, stats, semanticSearch, responseTime] = await Promise.all([
    listSessions(ws.id, { page, q, status, issue, excludeCallers, ...range, tz }),
    // Strip follows the date filter so its totals match the table.
    getDashboardStats(ws.id, { ...range, tz }),
    getSemanticSearchSettings(ws.id),
    getResponseTimeStats(ws.id, { ...range, tz }),
  ]);

  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <div className="content">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
        <h1 className="page" style={{ marginBottom: 0 }}>Sessions</h1>
        <LiveIndicator initial={stats.active} />
      </div>
      <p className="sub">Every session the agent has run — transcript, audio, flags and AI analysis.</p>

      <DashboardStrip
        total={stats.total}
        completed={stats.completed}
        abandoned={stats.abandoned}
        missedQuestions={stats.missedQuestions}
        avgDuration={stats.avgDurationSec != null ? fmtDuration(stats.avgDurationSec) : "—"}
        cost={stats.cost}
        responseP50={responseTime?.p50 ?? null}
        responseP90={responseTime?.p90 ?? null}
        responseHref={`${ws.path}/analytics?${rangeQuery({ ...sp, period: sp.period ?? "all" })}`}
      />

      <Suspense>
        <SessionsFilter
          sessions={sessions}
          page={page}
          total={total}
          totalPages={totalPages}
          semanticSearchEnabled={semanticSearch.enabled}
        />
      </Suspense>
    </div>
  );
}
