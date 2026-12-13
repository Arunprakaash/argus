import { Suspense } from "react";
import { getResponseTimeStats, getSessionTrends } from "@/lib/data";
import { getRequestTimeZone } from "@/lib/tz-server";
import { rangeFilter, type RangeParams } from "@/lib/tz";
import PerformanceView from "@/components/PerformanceView";
import SessionTrends from "@/components/SessionTrends";
import DateRangeFilter from "@/components/DateRangeFilter";
import { requireWorkspace } from "@/lib/tenancy";

export const dynamic = "force-dynamic";

const DEFAULT_PERIOD = "30d";

export default async function AnalyticsPage({
  params,
  searchParams,
}: {
  params: Promise<{ org: string; workspace: string }>;
  searchParams: Promise<RangeParams>;
}) {
  const [{ org, workspace }, sp] = await Promise.all([params, searchParams]);
  const { ws } = await requireWorkspace(org, workspace);
  const tz = await getRequestTimeZone();
  const range = { ...rangeFilter(sp, tz, DEFAULT_PERIOD), tz };
  const [trends, stats] = await Promise.all([getSessionTrends(ws.id, range), getResponseTimeStats(ws.id, range)]);
  const hasSessions = trends.points.some((p) => p.sessions > 0);

  return (
    <div className="content">
      <div className="pf-top">
        <h1 className="page" style={{ marginBottom: 0 }}>Analytics</h1>
        <Suspense>
          <DateRangeFilter defaultPeriod={DEFAULT_PERIOD} align="right" />
        </Suspense>
      </div>
      <p className="sub">How the agent is doing.</p>

      <h2 className="an-h">Sessions</h2>

      {hasSessions
        ? <SessionTrends trends={trends} />
        : <div className="empty">No sessions in this period.</div>}

      <h2 className="an-h">Response time</h2>

      {stats && stats.n > 0
        ? <PerformanceView stats={stats} />
        : <div className="empty">No replies with timing data in this period.</div>}
    </div>
  );
}
