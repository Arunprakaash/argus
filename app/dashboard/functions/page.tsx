import type { ReactNode } from "react";
import { ArrowRightIcon, BoltIcon, CheckIcon, FlagIcon, QueueIcon, ScaleIcon, StopIcon } from "@/components/icons";
import { db } from "@/lib/db";
import { fmtAgo } from "@/lib/format";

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

type CheckStats = { kind: string; ok: number; failed: number; total: number; lastError: { message: string; at: string } | null };

/** Exact counts (head requests), so nothing is capped by the API's row limit. */
async function getStats() {
  const supabase = db();
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString();
  const count = async (f: { kind?: string; status?: string; recent?: boolean }) => {
    let q = supabase.from("analyses").select("id", { count: "exact", head: true });
    if (f.kind) q = q.eq("kind", f.kind);
    if (f.status) q = q.eq("status", f.status);
    if (f.recent) q = q.gte("created_at", since);
    const { count: n, error } = await q;
    if (error) throw new Error(`analyses count: ${error.message}`);
    return n ?? 0;
  };
  const lastError = async (kind: string) => {
    const { data } = await supabase
      .from("analyses")
      .select("error, created_at")
      .eq("kind", kind)
      .eq("status", "error")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return data ? { message: shortError(String(data.error ?? "Unknown error")), at: data.created_at as string } : null;
  };

  const [last, checks] = await Promise.all([
    supabase.from("analyses").select("created_at").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    Promise.all(
      CHECKS.map(async ({ kind }): Promise<CheckStats> => {
        const [ok, failed, total, err] = await Promise.all([
          count({ kind, status: "done", recent: true }),
          count({ kind, status: "error", recent: true }),
          count({ kind }),
          lastError(kind),
        ]);
        return { kind, ok, failed, total, lastError: err };
      }),
    ),
  ]);

  const runs = checks.reduce((n, c) => n + c.ok + c.failed, 0);
  const failed = checks.reduce((n, c) => n + c.failed, 0);
  return {
    lastRun: (last.data as { created_at?: string } | null)?.created_at ?? null,
    runs,
    failed,
    allTime: checks.reduce((n, c) => n + c.total, 0),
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

export default async function FunctionsPage() {
  const s = await getStats();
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
            {CHECKS.map((c) => (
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
            <span>Checks · last {WINDOW_DAYS} days</span>
            <span className="fn-legend">
              <i className="ok" /> Done <i className="bad" /> Failed
            </span>
          </div>
          {CHECKS.map((c) => {
            const st = s.checks.find((x) => x.kind === c.kind)!;
            const runs = st.ok + st.failed;
            return (
              <div key={c.kind} className="fn-check">
                <div className="fn-check-n">{c.icon}{c.label}</div>
                <div className="fn-bar" role="img" aria-label={`${st.ok} done, ${st.failed} failed`}>
                  {runs === 0 ? (
                    <span className="fn-bar-empty">No runs</span>
                  ) : (
                    <>
                      {st.ok > 0 && <i className="ok" style={{ flexGrow: st.ok }} title={`${st.ok} done`} />}
                      {st.failed > 0 && <i className="bad" style={{ flexGrow: st.failed }} title={`${st.failed} failed`} />}
                    </>
                  )}
                </div>
                <div className="fn-check-v">
                  <b>{st.ok}</b> done{st.failed > 0 && <> · <b className="fn-bad">{st.failed}</b> failed</>}
                </div>
                <div className="fn-check-e" title={st.lastError?.message}>
                  {st.lastError ? <>Last failure {fmtAgo(st.lastError.at)}: <span className="mono">{st.lastError.message}</span></> : "Never failed"}
                </div>
              </div>
            );
          })}
        </div>

        <div className="fn-foot">{s.allTime.toLocaleString()} analyses all time</div>
      </div>
    </div>
  );
}
