import type { ReactNode } from "react";
import { ArrowRightIcon, BoltIcon, CheckIcon, FlagIcon, QueueIcon, ScaleIcon, StopIcon } from "@/components/icons";
import { db } from "@/lib/db";
import { fmtAgo } from "@/lib/format";
import { startOfDayInTz } from "@/lib/tz";
import { getRequestTimeZone } from "@/lib/tz-server";
import { requireWorkspace, type WorkspaceId } from "@/lib/tenancy";
import { getAgentProfile } from "@/lib/settings";
import UptimeBars from "./UptimeBars";
import { LEVEL_TEXT, successRate, type DayRuns } from "./uptime";

export const dynamic = "force-dynamic";

/** Health is judged on recent runs; all-time totals hide whether it works today. */
const WINDOW_DAYS = 7;

const CHECKS: { kind: string; label: string; icon: ReactNode }[] = [
  { kind: "coverage_recheck", label: "Coverage re-check", icon: <ScaleIcon size={16} /> },
  { kind: "issue_detection", label: "Issue detection", icon: <FlagIcon size={16} /> },
  { kind: "completion", label: "Completion", icon: <CheckIcon size={16} /> },
];

/** First sentence, with masked secrets (long runs of *) collapsed. */
const shortError = (msg: string) => msg.replace(/\*{4,}/g, "…").split(/(?<=\.)\s/)[0];

type CheckStats = { kind: string; ok: number; failed: number; days: DayRuns[]; lastError: { message: string; at: string } | null };

/** Days shown in each check's status strip. */
const HISTORY_DAYS = 90;
const PAGE = 1000;

/** Every run in the window (paged past the API's row cap), bucketed by local day. */
async function dailyRuns(ws: WorkspaceId, tz: string, now: Date) {
  const since = startOfDayInTz(tz, new Date(now.getTime() - (HISTORY_DAYS - 1) * 86_400_000));
  const rows: { kind: string; status: string; created_at: string }[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db()
      .from("analyses")
      .select("kind, status, created_at")
      .eq("workspace_id", ws)
      .gte("created_at", since.toISOString())
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`analyses history: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }

  const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
  const dates = [...new Set(Array.from({ length: HISTORY_DAYS + 1 }, (_, i) => dayKey.format(new Date(now.getTime() - (HISTORY_DAYS - i) * 86_400_000))))].slice(-HISTORY_DAYS);

  return Object.fromEntries(
    CHECKS.map(({ kind }) => {
      const byDay = new Map(dates.map((date) => [date, { date, ok: 0, failed: 0 }]));
      for (const r of rows) {
        if (r.kind !== kind) continue;
        const d = byDay.get(dayKey.format(new Date(r.created_at)));
        if (d) r.status === "error" ? d.failed++ : d.ok++;
      }
      return [kind, [...byDay.values()]];
    }),
  ) as Record<string, DayRuns[]>;
}

async function getStats(ws: WorkspaceId, tz: string) {
  const supabase = db();
  const now = new Date();
  const lastError = async (kind: string) => {
    const { data } = await supabase
      .from("analyses")
      .select("error, created_at")
      .eq("workspace_id", ws)
      .eq("kind", kind)
      .eq("status", "error")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return data ? { message: shortError(String(data.error ?? "Unknown error")), at: data.created_at as string } : null;
  };

  const [last, allTime, history, errors] = await Promise.all([
    supabase.from("analyses").select("created_at").eq("workspace_id", ws).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("analyses").select("id", { count: "exact", head: true }).eq("workspace_id", ws),
    dailyRuns(ws, tz, now),
    Promise.all(CHECKS.map(async ({ kind }) => [kind, await lastError(kind)] as const)),
  ]);
  if (allTime.error) throw new Error(`analyses count: ${allTime.error.message}`);

  const recent = (kind: string) => history[kind].slice(-WINDOW_DAYS);
  const sum = (days: DayRuns[], k: "ok" | "failed") => days.reduce((n, d) => n + d[k], 0);
  const checks: CheckStats[] = CHECKS.map(({ kind }) => ({
    kind,
    ok: sum(recent(kind), "ok"),
    failed: sum(recent(kind), "failed"),
    days: history[kind],
    lastError: Object.fromEntries(errors)[kind] ?? null,
  }));

  const runs = checks.reduce((n, c) => n + c.ok + c.failed, 0);
  const failed = checks.reduce((n, c) => n + c.failed, 0);
  return {
    lastRun: (last.data as { created_at?: string } | null)?.created_at ?? null,
    runs,
    failed,
    allTime: allTime.count ?? 0,
    checks,
  };
}

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "—");

function Node({ icon, title, sub, strong }: { icon: ReactNode; title: string; sub: ReactNode; strong?: boolean }) {
  return (
    <div className={`fn-node${strong ? " strong" : ""}`}>
      <span className="fn-node-ic">{icon}</span>
      <div>
        <div className="fn-node-t">{title}</div>
        <div className="fn-node-s">{sub}</div>
      </div>
    </div>
  );
}

const Arrow = ({ label }: { label?: string }) => (
  <div className="fn-arrow" aria-hidden="true">
    {label && <span>{label}</span>}
    <ArrowRightIcon size={16} />
  </div>
);

export default async function FunctionsPage({ params }: { params: Promise<{ org: string; workspace: string }> }) {
  const { org, workspace } = await params;
  const { ws } = await requireWorkspace(org, workspace);
  const [s, profile] = await Promise.all([getRequestTimeZone().then((tz) => getStats(ws.id, tz)), getAgentProfile(ws.id)]);
  // The coverage re-check only runs for agents whose profile asks for it.
  const checks = CHECKS.filter((c) => c.kind !== "coverage_recheck" || profile.coverage);
  const healthy = s.failed === 0;

  return (
    <div className="content">
      <h1 className="page">Functions</h1>
      <p className="sub">Edge functions that analyse every interview.</p>

      <div className="card fn-card">
        <div className="card-h fn-card-h">
          <span className="fn-name"><BoltIcon size={16} /> analyze</span>
          <span className={`badge dot ${healthy ? "green" : "amber"}`}>
            {healthy ? "Healthy" : `${s.failed} failed this week`}
          </span>
        </div>

        <div className="fn-flow">
          <Node icon={<StopIcon size={18} />} title="Interview ends" sub="session closed" />
          <Arrow label="enqueue" />
          <Node icon={<QueueIcon size={18} />} title="Queue" sub={<span className="mono">analysis_jobs</span>} />
          <Arrow label="pg_net · cron 5 min" />
          <Node icon={<BoltIcon size={18} />} title="analyze" sub="Edge function" strong />
          <Arrow />
          <div className="fn-fan">
            {checks.map((c) => (
              <span key={c.kind} className="fn-fan-i">{c.icon}{c.label}</span>
            ))}
          </div>
        </div>

        <div className="fn-stats">
          <div className="fn-stat">
            <div className="st-l">Runs · {WINDOW_DAYS} days</div>
            <div className="st-v">{s.runs.toLocaleString()}</div>
          </div>
          <div className="fn-stat">
            <div className="st-l">Success</div>
            <div className="st-v">{pct(s.runs - s.failed, s.runs)}</div>
          </div>
          <div className="fn-stat">
            <div className="st-l">Failed · {WINDOW_DAYS} days</div>
            <div className={`st-v${s.failed ? " fn-bad" : ""}`}>{s.failed.toLocaleString()}</div>
          </div>
          <div className="fn-stat">
            <div className="st-l">Last run</div>
            <div className="st-v">{fmtAgo(s.lastRun)}</div>
          </div>
        </div>

        <div className="fn-checks">
          <div className="fn-checks-h">
            <span>Checks</span>
            <span className="fn-legend">
              {(["ok", "warn", "bad", "none"] as const).map((l) => (
                <span key={l}><i className={`up-sw ${l}`} />{LEVEL_TEXT[l]}</span>
              ))}
            </span>
          </div>
          {checks.map((c) => {
            const st = s.checks.find((x) => x.kind === c.kind)!;
            const rate = successRate(st.days);
            // Only a failure inside the health window is worth a line; older ones live in the bars.
            const recentError = st.failed > 0 ? st.lastError : null;
            return (
              <div key={c.kind} className="fn-check">
                <div className="fn-check-h">
                  <span className="fn-check-n">{c.icon}{c.label}</span>
                  <span className="fn-rate" title={`Success over the last ${HISTORY_DAYS} days`}>{rate ?? "—"}</span>
                </div>
                <UptimeBars days={st.days} label={c.label} />
                {recentError && (
                  <div className="fn-check-e" title={recentError.message}>
                    Failed {fmtAgo(recentError.at)}: <span className="mono">{recentError.message}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="fn-foot">{s.allTime.toLocaleString()} analyses all time</div>
      </div>
    </div>
  );
}
