import Link from "next/link";
import { getResponseTimeStats } from "@/lib/data";
import { getRequestTimeZone } from "@/lib/tz-server";
import PerformanceView from "@/components/PerformanceView";
import { requireWorkspace } from "@/lib/tenancy";

export const dynamic = "force-dynamic";

const PERIODS = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "all", label: "All time" },
];

export default async function AnalyticsPage({
  params,
  searchParams,
}: {
  params: Promise<{ org: string; workspace: string }>;
  searchParams: Promise<{ period?: string }>;
}) {
  const [{ org, workspace }, { period: raw }] = await Promise.all([params, searchParams]);
  const { ws } = await requireWorkspace(org, workspace);
  const period = PERIODS.some((p) => p.value === raw) ? raw! : "30d";
  const tz = await getRequestTimeZone();
  const stats = await getResponseTimeStats(ws.id, { period: period === "all" ? undefined : period, tz });

  return (
    <div className="content">
      <div className="pf-top">
        <h1 className="page" style={{ marginBottom: 0 }}>Analytics</h1>
        <div className="filter-group">
          <div className="filter-pills">
            {PERIODS.map((p) => (
              <Link key={p.value} href={`${ws.path}/analytics?period=${p.value}`} className={`pill pf-pill${period === p.value ? " active" : ""}`}>
                {p.label}
              </Link>
            ))}
          </div>
        </div>
      </div>
      <p className="sub">How the interview agent is doing.</p>

      <h2 className="an-h">Response time</h2>

      {stats && stats.n > 0
        ? <PerformanceView stats={stats} />
        : <div className="empty">No replies with timing data in this period.</div>}
    </div>
  );
}
