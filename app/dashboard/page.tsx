import { listSessions, getDashboardStats, getResponseTimeStats, PAGE_SIZE } from "@/lib/data";
import ResponseTimeCard from "@/components/ResponseTimeCard";
import { getSemanticSearchSettings } from "@/lib/settings";
import SessionsFilter from "@/components/SessionsFilter";
import LiveIndicator from "@/components/LiveIndicator";
import DashboardStrip from "@/components/DashboardStrip";
import { fmtDuration } from "@/lib/format";
import { Suspense } from "react";
import { getRequestTimeZone } from "@/lib/tz-server";

export const dynamic = "force-dynamic";

export default async function SessionsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; q?: string; status?: string; period?: string }>;
}) {
  const { page: pageParam, q, status, period } = await searchParams;
  const page = Math.max(1, Number(pageParam ?? 1));

  const tz = await getRequestTimeZone();

  const [{ sessions, total }, stats, semanticSearch, responseTime] = await Promise.all([
    listSessions({ page, q, status, period, tz }),
    // Strip follows the period filter so "Today" totals match the table.
    getDashboardStats({ period, tz }),
    getSemanticSearchSettings(),
    getResponseTimeStats({ period, tz }),
  ]);

  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <div className="content">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
        <h1 className="page" style={{ marginBottom: 0 }}>Sessions</h1>
        <LiveIndicator initial={stats.active} />
      </div>
      <p className="sub">Every interview the agent has run — transcript, audio, flags and AI analysis.</p>

      <DashboardStrip
        total={stats.total}
        completed={stats.completed}
        abandoned={stats.abandoned}
        withIssues={stats.withIssues}
        avgDuration={stats.avgDurationSec != null ? fmtDuration(stats.avgDurationSec) : "—"}
        estimatedCostUsd={stats.estimatedCostUsd}
        llmByModel={stats.llmByModel}
        ttsByModel={stats.ttsByModel}
        sttStats={stats.sttStats}
        responseP50={responseTime?.p50 ?? null}
        responseP90={responseTime?.p90 ?? null}
      />

      {responseTime && responseTime.n > 0 && <ResponseTimeCard stats={responseTime} />}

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
