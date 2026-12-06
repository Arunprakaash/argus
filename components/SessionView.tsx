"use client";

import { LocalTime } from "@/components/timezone";
import { useState, useEffect, useMemo } from "react";
import { statusBadgeClass, severityClass, fmtDuration, titleCase } from "@/lib/format";
import { useSetBreadcrumbTail } from "./breadcrumb-context";
import NotesPanel, { type NoteViewer } from "./NotesPanel";
import type { Mentionable } from "@/lib/mentions";
import TranscriptReplayPanel from "./TranscriptReplayPanel";
import { preconnectVideoOrigin } from "@/lib/video-preconnect";
import ResponseTimePanel, { ResponseChip } from "./ResponseTimePanel";
import SessionTimeline from "./SessionTimeline";
import SessionWhen from "./SessionWhen";
import { AgentProfileProvider, useToolLabel } from "./agent-profile-context";
import type { AgentProfile } from "@/lib/agent-profile";
import { matchRepliesToTurns, type Reply } from "@/lib/response-time";
import { fmtUsd, USAGE_TYPE_LABEL } from "@/lib/cost";
import type { CostSummary } from "@/lib/pricing";


function num(n: unknown): string {
  const v = Number(n);
  return Number.isFinite(v) ? v.toLocaleString() : String(n);
}
function secs(n: unknown): string {
  const v = Number(n);
  return Number.isFinite(v) ? fmtDuration(v) : "—";
}

const USAGE_FIELDS: Record<string, { label: string; fmt: (v: unknown) => string }> = {
  input_tokens: { label: "Input tokens", fmt: num },
  output_tokens: { label: "Output tokens", fmt: num },
  input_audio_tokens: { label: "Input audio tokens", fmt: num },
  output_audio_tokens: { label: "Output audio tokens", fmt: num },
  input_cached_tokens: { label: "Cached input tokens", fmt: num },
  input_cached_text_tokens: { label: "Cached text tokens", fmt: num },
  characters_count: { label: "Characters", fmt: num },
  audio_duration: { label: "Audio", fmt: secs },
  total_requests: { label: "Requests", fmt: num },
};

const TABS = ["Transcript", "Analysis", "Questions", "Usage", "Response time", "Timeline"] as const;
type Tab = (typeof TABS)[number];

const TOOL_COLOR = "var(--muted)";

type MergedItem =
  | { _kind: "turn"; id: string; role: string; text: string; ts: string; interrupted?: boolean }
  | { _kind: "tool"; _idx: number; ts: string; name: string; args: any; output: any };

function ToolCallRow({ item }: { item: Extract<MergedItem, { _kind: "tool" }> }) {
  const [open, setOpen] = useState(false);
  const toolLabel = useToolLabel();
  const c = TOOL_COLOR;
  return (
    <div style={{ margin: "3px 0" }}>
      <div
        onClick={() => setOpen(o => !o)}
        style={{
          display: "flex", alignItems: "center", gap: 10,
          padding: "8px 14px", cursor: "pointer",
          background: `color-mix(in srgb, ${c} ${open ? 21 : 13}%, transparent)`,
          fontSize: 12,
        }}
      >
        <span style={{ color: c, fontSize: 11, fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase", flexShrink: 0 }}>Tool call</span>
        <span style={{ fontFamily: "var(--mono)", fontSize: 12, color: "var(--text)" }}>{toolLabel(item.name)}</span>
        <span className="ts" style={{ marginLeft: "auto" }}><LocalTime iso={item.ts} /></span>
        <span style={{ color: "var(--muted)", fontSize: 10 }}>{open ? "▲" : "▼"}</span>
      </div>
      {open && (
        <div style={{ background: `color-mix(in srgb, ${c} 5%, transparent)`, borderTop: `1px solid color-mix(in srgb, ${c} 19%, transparent)`, padding: "10px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
          {item.args != null && (
            <div>
              <div style={{ fontSize: 10, textTransform: "uppercase", color: "var(--muted)", marginBottom: 3, letterSpacing: "0.06em" }}>Arguments</div>
              <pre style={{ margin: 0, fontFamily: "var(--mono)", fontSize: 11, whiteSpace: "pre-wrap", wordBreak: "break-all", color: "var(--text)", background: "var(--bg)", padding: "8px", border: "1px solid var(--border)" }}>
                {typeof item.args === "string" ? item.args : JSON.stringify(item.args, null, 2)}
              </pre>
            </div>
          )}
          {item.output != null && (
            <div>
              <div style={{ fontSize: 10, textTransform: "uppercase", color: "var(--muted)", marginBottom: 3, letterSpacing: "0.06em" }}>Output</div>
              <pre style={{ margin: 0, fontFamily: "var(--mono)", fontSize: 11, whiteSpace: "pre-wrap", wordBreak: "break-all", color: "var(--text)", background: "var(--bg)", padding: "8px", border: "1px solid var(--border)" }}>
                {typeof item.output === "string" ? item.output : JSON.stringify(item.output, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function TranscriptWithTools({ transcript, toolEvents, replyByTurn }: { transcript: any[]; toolEvents: any[]; replyByTurn?: Map<string, Reply> }) {
  const toolItems: Extract<MergedItem, { _kind: "tool" }>[] = [];
  let idx = 0;
  for (const ev of toolEvents) {
    const calls: any[] = ev.payload?.function_calls ?? [];
    const outputs: any[] = ev.payload?.function_call_outputs ?? [];
    calls.forEach((c: any, i: number) => {
      toolItems.push({ _kind: "tool", _idx: idx++, ts: ev.ts, name: c.name ?? "", args: c.arguments ?? null, output: outputs[i] ?? null });
    });
  }
  const merged: MergedItem[] = [
    ...transcript.map((t: any) => ({ _kind: "turn" as const, ...t })),
    ...toolItems,
  ].sort((a, b) => new Date(a.ts).getTime() - new Date(b.ts).getTime());

  if (merged.length === 0) return <div className="empty">No transcript.</div>;

  return (
    <div className="transcript">
      {merged.map((item) => {
        if (item._kind === "turn") {
          return (
            <div className={`turn ${item.role}${item.interrupted ? " interrupted" : ""}`} key={item.id}>
              <div className="avatar">{(item.role === "assistant" ? "A" : "C")}</div>
              <div className="turn-body">
                <div className="turn-role">{item.role === "assistant" ? "Agent" : "Candidate"}</div>
                <div className="txt">{item.text}</div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div className="ts"><LocalTime iso={item.ts} /></div>
                  {replyByTurn?.get(item.id) && <ResponseChip reply={replyByTurn.get(item.id)!} />}
                  {item.interrupted && (
                    <span style={{ fontSize: 10, color: "var(--muted)", letterSpacing: "0.04em", textTransform: "uppercase" }}>interrupted</span>
                  )}
                </div>
              </div>
            </div>
          );
        }
        return <ToolCallRow key={`tool-${item._idx}`} item={item} />;
      })}
    </div>
  );
}

function Tile({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="vtile">
      <div className="vt-l">{label}</div>
      <div className="vt-v">{value}</div>
    </div>
  );
}

type QuestionStatus = "asked" | "missing" | "pending";

type QuestionItem = { index: number; text: string; status: QuestionStatus };

function QuestionRow({ item }: { item: QuestionItem }) {
  const icon = item.status === "asked" ? "✓" : item.status === "missing" ? "○" : "—";
  return (
    <div className={`q-row q-row-${item.status}`}>
      <span className={`q-check q-check-${item.status}`} aria-hidden>{icon}</span>
      <span className="q-num">{item.index}</span>
      <span className="q-text">{item.text}</span>
    </div>
  );
}

function QuestionsPanel({
  fixedQuestions,
  coverageReady,
  missing,
  askedCount,
}: {
  fixedQuestions: string[];
  coverageReady: boolean;
  missing: string[];
  askedCount: number;
}) {
  const items: QuestionItem[] = fixedQuestions.map((text, i) => ({
    index: i + 1,
    text,
    status: !coverageReady ? "pending" : missing.includes(text) ? "missing" : "asked",
  }));
  const missingItems = items.filter((item) => item.status === "missing");
  const askedItems = items.filter((item) => item.status === "asked");
  const missingCount = missingItems.length;
  const total = fixedQuestions.length;
  const progressPct = coverageReady && total > 0 ? Math.round((askedCount / total) * 100) : 0;

  let statusLine: React.ReactNode;
  if (!coverageReady) {
    statusLine = <span className="q-status-muted">Coverage analysis pending…</span>;
  } else if (missingCount === 0) {
    statusLine = "All questions were asked";
  } else {
    statusLine = (
      <span className="q-status-warn">
        {missingCount} question{missingCount !== 1 ? "s" : ""} never asked
      </span>
    );
  }

  const renderList = (list: QuestionItem[], muted?: boolean) => (
    <div className={`q-list${muted ? " q-list-muted" : ""}`}>
      {list.map((item) => <QuestionRow key={item.index} item={item} />)}
    </div>
  );

  return (
    <div className="q-panel">
      <div className="q-summary">
        <div className="q-summary-top">
          <span className="q-summary-count">
            {coverageReady ? `${askedCount} of ${total} asked` : `${total} question${total !== 1 ? "s" : ""}`}
          </span>
          {coverageReady && total > 0 && (
            <span className="q-summary-pct">{progressPct}%</span>
          )}
        </div>
        {coverageReady && total > 0 && (
          <div className="q-progress" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
            <div className="q-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        )}
        <div className="q-status">{statusLine}</div>
      </div>

      {!coverageReady
        ? renderList(items)
        : missingCount === 0
        ? renderList(items)
        : (
          <>
            <div className="q-section">
              <div className="q-section-h">Missing ({missingCount})</div>
              {renderList(missingItems)}
            </div>
            {askedItems.length > 0 && (
              <div className="q-section">
                <div className="q-section-h">Asked ({askedItems.length})</div>
                {renderList(askedItems, true)}
              </div>
            )}
          </>
        )}
    </div>
  );
}

export default function SessionView({
  data,
  viewer,
  people,
}: {
  data: any;
  viewer: NoteViewer;
  people: Mentionable[];
}) {
  const s = data.session;
  const coverage = data.analyses["coverage_recheck"]?.verdict;
  const completion = data.analyses["completion"]?.verdict;
  const issues = data.analyses["issue_detection"]?.verdict;
  const quality = data.analyses["quality"]?.verdict;
  const fixedQuestions: string[] = s.fixed_questions ?? [];
  // What this workspace's agent profile makes meaningful: the coverage re-check
  // needs fixed questions; the judge verdict needs coverage plus a judge tool.
  const profile: AgentProfile = data.profile;
  const hasCoverage = profile.coverage && fixedQuestions.length > 0;
  const hasJudge = hasCoverage && !!profile.judge;
  const tabs = useMemo(() => TABS.filter((t) => t !== "Questions" || fixedQuestions.length > 0), [fixedQuestions.length]);
  const modelUsage: any[] = s.metrics?.model_usage ?? [];
  const cost: CostSummary | undefined = data.cost;
  const lineCost = new Map(cost?.lines.map((l) => [`${l.type}|${l.model}`, l.costUsd]) ?? []);
  const missing: string[] = coverage?.missing ?? [];
  const coverageReady = coverage != null;
  const askedCount = coverageReady ? fixedQuestions.length - missing.length : 0;

  const replies: Reply[] = data.activity?.replies ?? [];
  const replyByTurn = useMemo(() => matchRepliesToTurns(data.transcript ?? [], replies), [data.transcript, replies]);

  useSetBreadcrumbTail(s.room_name);
  const [tab, setTab] = useState<Tab>("Transcript");
  const interviewVideoUrl = data.interviewVideoUrl ?? null;
  const videoExpiresInSec = data.interviewVideoExpiresInSec ?? 600;

  // Deep link: ?tab=response-time (from the dashboard's slowest-sessions list)
  useEffect(() => {
    const want = new URLSearchParams(window.location.search).get("tab");
    const match = tabs.find((t) => t.toLowerCase().replace(/\s+/g, "-") === want);
    if (match) setTab(match);
  }, [tabs]);

  useEffect(() => {
    if (!interviewVideoUrl) return;
    return preconnectVideoOrigin(interviewVideoUrl);
  }, [interviewVideoUrl]);

  useEffect(() => {
    function handler(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      const idx = parseInt(e.key) - 1;
      if (idx >= 0 && idx < tabs.length) setTab(tabs[idx]);
    }
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [tabs]);

  const judge =
    coverage?.agreesWithAgent === true ? "✓ Correct"
    : coverage?.agreesWithAgent === false ? "✗ Disagreed"
    : "—";
  const agreeClass =
    coverage?.agreesWithAgent === true ? "green"
    : coverage?.agreesWithAgent === false ? "red" : "gray";

  return (
    <AgentProfileProvider profile={profile}>
    <div className="detail-shell">
      <div className="detail-frame">
        <div className="detail-primary">
          <div className="detail-top"><div className="detail-inner">
      {/* Header */}
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 2 }}>
            <h1 className="page" style={{ marginBottom: 0 }}>{s.candidate_name || "Unknown candidate"}</h1>
            <span className={`badge dot ${statusBadgeClass(s.status)}`}>{s.status}</span>
          </div>
          <SessionWhen startedAt={s.started_at} endedAt={s.ended_at} durationSec={s.duration_sec} />
        </div>
        <a
          href={`/api/sessions/${s.id}/export`}
          download
          className="btn"
          style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 5 }}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
          </svg>
          Export Excel
        </a>
      </div>

      {/* Verdict strip */}
      <div className="verdict-strip">
        {hasJudge && <Tile label="Judge" value={judge} />}
        {hasCoverage && <Tile label="Coverage" value={coverage ? `${askedCount}/${fixedQuestions.length}` : "—"} />}
        <Tile label="Issues" value={issues?.findings?.length ?? "—"} />
        <Tile label="Flags" value={data.flags.length} />
        <Tile label="Duration" value={fmtDuration(s.duration_sec)} />
        <Tile label="Completion" value={completion?.cleanlyCompleted ? "Clean" : titleCase(s.completion_reason)} />
      </div>

      {/* Tabs */}
      <div className="tabbar">
        {tabs.map((t) => (
          <button key={t} className={`tab${tab === t ? " active" : ""}`} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      </div></div>

          <div className="detail-content">
            <div className="detail-inner">
              <div className="tabpanel">

        {/* ── Transcript ─────────────────────────────────────── */}
        {tab === "Transcript" && (
          interviewVideoUrl
            ? (
              <TranscriptReplayPanel
                sessionId={s.id}
                videoUrl={interviewVideoUrl}
                expiresInSec={videoExpiresInSec}
                transcript={data.transcript}
                toolEvents={data.toolEvents ?? []}
                startedAt={s.started_at}
                durationSec={s.duration_sec}
                flags={data.flags ?? []}
                replyByTurn={replyByTurn}
              />
            )
            : <TranscriptWithTools transcript={data.transcript} toolEvents={data.toolEvents ?? []} replyByTurn={replyByTurn} />
        )}


        {/* ── Analysis ───────────────────────────────────────── */}
        {tab === "Analysis" && (
          <div className="analysis-grid">
            {/* Coverage (and the agent's own judge, when it has one) */}
            {hasCoverage && (
            <div className={`card an-card${coverage?.agreesWithAgent === false || missing.length > 0 ? " an-warn" : " an-ok"}`}>
              <div className="card-h">
                {hasJudge ? <>Coverage &amp; judge</> : "Coverage"}
                {hasJudge && <span className={`badge ${agreeClass}`}>{judge}</span>}
              </div>
              <div className="card-b">
                {!coverage ? <div className="muted">Pending analysis…</div> : (
                  <>
                    <div className="an-row">
                      <div className="an-metric">
                        <div className="an-val">{askedCount}<span className="an-of">/{fixedQuestions.length}</span></div>
                        <div className="an-lbl">questions covered</div>
                      </div>
                      <div className="an-checks">
                        <div className="an-check-row">
                          <span className="an-dot" data-ok={!coverage.ourMissingDetected} />
                          <span>Re-check: {coverage.ourMissingDetected ? <span className="an-warn-t">{missing.length} missing</span> : "all covered"}</span>
                        </div>
                        {hasJudge && (
                          <div className="an-check-row">
                            <span className="an-dot" data-ok={coverage.agentDetectedMissing === false} />
                            <span>Agent judge: {coverage.agentDetectedMissing === null ? "no verdict"
                              : coverage.agentDetectedMissing ? <span className="an-warn-t">flagged gaps</span>
                              : "all covered"}</span>
                          </div>
                        )}
                      </div>
                    </div>
                    {missing.length > 0 && (
                      <button type="button" className="q-link" onClick={() => setTab("Questions")}>
                        View {missing.length} missing question{missing.length !== 1 ? "s" : ""} →
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
            )}

            {/* Completion */}
            <div className={`card an-card${completion && !completion.cleanlyCompleted ? " an-warn" : " an-ok"}`}>
              <div className="card-h">Completion</div>
              <div className="card-b">
                {!completion ? <div className="muted">Pending analysis…</div> : (
                  <>
                    <div className="an-row">
                      <div className="an-metric">
                        <div className="an-val" style={{ fontSize: 22 }}>{completion.cleanlyCompleted ? "Clean" : "Partial"}</div>
                        <div className="an-lbl">{titleCase(completion.reason)}</div>
                      </div>
                      <div className="an-checks">
                        <div className="an-check-row">
                          <span className="an-dot" data-ok={completion.cleanlyCompleted} />
                          <span>Clean finish</span>
                        </div>
                        <div className="an-check-row">
                          <span className="an-dot" data-ok />
                          <span>{fmtDuration(completion.durationSec)} duration</span>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Issues — full width, prominent */}
            <div className={`card an-card span2${issues?.findings?.length ? " an-issues" : " an-ok"}`}>
              <div className="card-h">
                Detected issues
                {issues?.findings?.length
                  ? <span className="badge amber">{issues.findings.length}</span>
                  : <span className="badge green">none</span>}
              </div>
              <div className="card-b">
                {!issues ? <div className="muted">Pending analysis…</div>
                  : issues.findings?.length === 0
                  ? <div className="an-clear">No issues detected in this session.</div>
                  : <div className="findings-grid">
                    {issues.findings.map((f: any, i: number) => (
                      <div className="finding-card" key={i}>
                        <div className="row" style={{ marginBottom: 6 }}>
                          <span className={`badge ${severityClass(f.severity)}`}>{f.severity}</span>
                          <strong style={{ fontSize: 13 }}>{titleCase(f.category)}</strong>
                        </div>
                        <div className="ev">{f.evidence}</div>
                      </div>
                    ))}
                  </div>}
              </div>
            </div>

            {/* Flags */}
            <div className={`card an-card span2${data.flags.length ? " an-warn" : " an-ok"}`}>
              <div className="card-h">
                Behavioral flags
                {data.flags.length
                  ? <span className="badge amber">{data.flags.length}</span>
                  : <span className="badge green">none</span>}
              </div>
              <div className="card-b">
                {data.flags.length === 0
                  ? <div className="an-clear">No behavioral flags raised.</div>
                  : data.flags.map((f: any) => (
                    <div className="finding" key={f.id}>
                      <div className="row">
                        <span className="badge">{titleCase(f.type)}</span>
                        <span className="muted mono"><LocalTime iso={f.ts} /></span>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        )}

        {/* ── Questions ──────────────────────────────────────── */}
        {tab === "Questions" && (
          fixedQuestions.length === 0
            ? <div className="empty">No fixed questions configured for this session.</div>
            : <QuestionsPanel
                fixedQuestions={fixedQuestions}
                coverageReady={coverageReady}
                missing={missing}
                askedCount={askedCount}
              />
        )}

        {/* ── Usage ──────────────────────────────────────────── */}
        {tab === "Usage" && (
          <div>
            {cost && modelUsage.length > 0 && (
              <div className="usage-total">
                <div>
                  <div className="v">{cost.totalUsd != null ? fmtUsd(cost.totalUsd) : "—"}</div>
                  <div className="l">Session cost</div>
                </div>
                <p className="muted">
                  {cost.problem ?? `Usage LiveKit reported for this session, at LiveKit's published ${cost.plan?.name} plan prices.${cost.unpriced.length ? ` Excludes ${cost.unpriced.join(", ")} (no published price).` : ""}`}
                </p>
              </div>
            )}
            {modelUsage.length === 0
              ? <div className="empty">No usage captured for this session.</div>
              : modelUsage.map((u: any, i: number) => {
                const fields = Object.entries(u).filter(([k, v]) => USAGE_FIELDS[k] && Number(v) > 0);
                const key = `${u.type}|${u.model}`;
                const priced = lineCost.get(key);
                return (
                  <div className="usage-block" key={i}>
                    <div className="uh">
                      <strong>{USAGE_TYPE_LABEL[u.type] || titleCase(u.type)}</strong>
                      <span className="um">{u.model}</span>
                      {lineCost.has(key) && <span className="uc">{priced != null ? fmtUsd(priced) : "no price"}</span>}
                    </div>
                    <div className="ub">
                      {fields.length === 0
                        ? <span className="muted">No measured usage.</span>
                        : <div className="fieldgrid">
                          {fields.map(([k, v]) => (
                            <div className="field" key={k}>
                              <div className="v">{USAGE_FIELDS[k].fmt(v)}</div>
                              <div className="l">{USAGE_FIELDS[k].label}</div>
                            </div>
                          ))}
                        </div>}
                    </div>
                  </div>
                );
              })}
            {quality && (
              <div className="usage-block" style={{ marginTop: 16 }}>
                <div className="uh"><strong>Quality</strong></div>
                <div className="ub">
                  <dl className="kv">
                    {Object.entries(quality).map(([k, v]) => (
                      <div key={k} style={{ display: "contents" }}>
                        <dt>{titleCase(k)}</dt>
                        <dd>{typeof v === "object" ? JSON.stringify(v) : String(v)}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── Response time ──────────────────────────────────── */}
        {tab === "Response time" && <ResponseTimePanel replies={replies} start={data.activity?.start} />}

        {/* ── Timeline ───────────────────────────────────────── */}
        {tab === "Timeline" && (
          data.activity
            ? <SessionTimeline activity={data.activity} events={data.timeline ?? []} />
            : <div className="empty">No events.</div>
        )}

              </div>
            </div>
          </div>
        </div>
        <aside className="detail-notes">
          <NotesPanel
            sessionId={s.id}
            initial={data.threads ?? []}
            viewer={viewer}
            people={people}
          />
        </aside>
      </div>
    </div>
    </AgentProfileProvider>
  );
}
