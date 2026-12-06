import Link from "next/link";
import { getResponseTimeStats } from "@/lib/data";
import { getRequestTimeZone } from "@/lib/tz-server";
import PerformanceView from "@/components/PerformanceView";

export const dynamic = "force-dynamic";

const PERIODS = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "all", label: "All time" },
];

export default async function PerformancePage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const { period: raw } = await searchParams;
  const period = PERIODS.some((p) => p.value === raw) ? raw! : "30d";
  const tz = await getRequestTimeZone();
  const stats = await getResponseTimeStats({ period: period === "all" ? undefined : period, tz });

  return (
    <div className="content">
      <div className="pf-top">
        <h1 className="page" style={{ marginBottom: 0 }}>Performance</h1>
        <div className="filter-group">
          <div className="filter-pills">
            {PERIODS.map((p) => (
              <Link key={p.value} href={`/dashboard/performance?period=${p.value}`} className={`pill pf-pill${period === p.value ? " active" : ""}`}>
                {p.label}
              </Link>
            ))}
          </div>
        </div>
      </div>
      <p className="sub">How fast the agent replies to candidates.</p>

      {stats && stats.n > 0
        ? <PerformanceView stats={stats} />
        : <div className="empty">No replies with timing data in this period.</div>}
    </div>
  );
}
