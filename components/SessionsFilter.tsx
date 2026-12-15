"use client";

import { LocalTime } from "@/components/timezone";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useCallback, useTransition, useState, useRef, useEffect } from "react";
import { statusBadgeClass, fmtDuration } from "@/lib/format";
import SessionsTable from "@/components/SessionsTable";
import Pager from "@/components/Pager";
import type { SessionRow } from "@/lib/data";
import { useWorkspace } from "./workspace-context";
import { useAgentProfile, useTerms } from "./agent-profile-context";
import Select from "./Select";
import { ANY_ISSUE, issuesFor, parseIssueFilter } from "@/lib/issues";
import SaveViewButton from "./SaveViewButton";
import DateRangeFilter from "./DateRangeFilter";
import { SHOW_TEST_CALLS, showTestCalls } from "@/lib/test-calls";

const STATUSES = [
  { value: "", label: "All" },
  { value: "active", label: "Active" },
  { value: "completed", label: "Completed" },
  { value: "abandoned", label: "Abandoned" },
];

// Typing waits this long before searching, so the list and stats don't reload per keystroke.
const KEYWORD_DEBOUNCE_MS = 300;
// Semantic search embeds the query (a paid call), so it waits a little longer.
const SEMANTIC_DEBOUNCE_MS = 500;

const EXAMPLES = [
  "caller sounded confused",
  "the agent repeated itself",
  "sessions where profanity was handled",
  "calls that ended early",
  "someone asked to talk to a human",
  "who asked to reschedule?",
];

// Typewriter timings for the example queries.
const TYPE = { startMs: 600, charMs: 48, holdMs: 1800, eraseMs: 28, nextMs: 400 };

/** Cycles example queries in the empty search box. Its own component, so only it re-renders per letter. */
function ExampleQueries() {
  const [text, setText] = useState("");
  useEffect(() => {
    let phraseIdx = 0;
    let charIdx = 0;
    let deleting = false;
    let timer: ReturnType<typeof setTimeout>;

    function tick() {
      const phrase = EXAMPLES[phraseIdx];
      if (!deleting) {
        charIdx++;
        setText(phrase.slice(0, charIdx));
        if (charIdx === phrase.length) {
          deleting = true;
          timer = setTimeout(tick, TYPE.holdMs);
        } else {
          timer = setTimeout(tick, TYPE.charMs);
        }
      } else {
        charIdx--;
        setText(phrase.slice(0, charIdx));
        if (charIdx === 0) {
          deleting = false;
          phraseIdx = (phraseIdx + 1) % EXAMPLES.length;
          timer = setTimeout(tick, TYPE.nextMs);
        } else {
          timer = setTimeout(tick, TYPE.eraseMs);
        }
      }
    }

    timer = setTimeout(tick, TYPE.startMs);
    return () => clearTimeout(timer);
  }, []);

  return (
    <span className="filter-search-ghost">
      <span style={{ opacity: 0.5 }}>e.g. </span>{text}<span className="filter-search-caret" />
    </span>
  );
}

type SemanticResult = {
  id: string; candidate_name: string | null; agent_name: string | null;
  interview_type: string | null; status: string; duration_sec: number | null;
  started_at: string | null; room_name: string; similarity: number;
};

export default function SessionsFilter({
  sessions,
  page,
  total,
  totalPages,
  semanticSearchEnabled = false,
}: {
  sessions: SessionRow[];
  page: number;
  total: number;
  totalPages: number;
  semanticSearchEnabled?: boolean;
}) {
  const router = useRouter();
  const ws = useWorkspace();
  const { Person } = useTerms();
  const pathname = usePathname();
  const params = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const q = params.get("q") ?? "";
  const status = params.get("status") ?? "";
  const issue = parseIssueFilter(params.get("issue")) ?? "";
  const profile = useAgentProfile();
  const tests = params.get("tests") ?? "";
  const testsShown = showTestCalls({ q, tests });
  const issueOptions = [
    { value: "", label: "All sessions" },
    { value: ANY_ISSUE, label: "Any issue" },
    ...issuesFor(profile).map((i) => ({ value: i.key, label: i.label })),
  ];

  const [nlResults, setNlResults] = useState<SemanticResult[] | null>(null);
  const [nlQuery, setNlQuery] = useState("");
  const [nlLoading, setNlLoading] = useState(false);
  const [queryMode, setQueryMode] = useState<"keyword" | "semantic" | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [inputFocused, setInputFocused] = useState(false);
  const [inputValue, setInputValue] = useState(q);
  // The in-flight semantic search; a newer query aborts it so results never arrive out of order.
  const semanticRef = useRef<AbortController | null>(null);
  const [nlError, setNlError] = useState<string | null>(null);

  useEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    semanticRef.current?.abort();
  }, []);

  /** Apply filter changes to the URL. Typing replaces the history entry instead of adding one per search. */
  const push = useCallback(
    (updates: Record<string, string>, opts: { replace?: boolean } = {}) => {
      // The live URL, not the render-time params: a debounced search may fire after another filter changed.
      const current = window.location.search.replace(/^\?/, "");
      const next = new URLSearchParams(current);
      for (const [k, v] of Object.entries(updates)) {
        if (!v || v === "all" || v === "") next.delete(k);
        else next.set(k, v);
      }
      next.delete("page");
      if (next.toString() === current) return;
      const href = `${pathname}?${next.toString()}`;
      startTransition(() => (opts.replace ? router.replace(href) : router.push(href)));
    },
    [pathname, router],
  );

  function isNLQuery(val: string): boolean {
    const s = val.toLowerCase().trim();
    const words = s.split(/\s+/);
    if (words.length === 1) return false;
    if (s.includes("?")) return true;
    if (words.length >= 4) return true;
    const nlWords = /\b(who|what|when|where|why|how|did|was|were|has|have|had|is|are|can|could|should|would|will|mention|said|talked|spoke|discuss|asked|confused|struggled|failed|passed|answered|about|regarding|related|topic|experience|candidate|interviewer)\b/;
    return nlWords.test(s);
  }

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const val = e.target.value;
    setInputValue(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);

    semanticRef.current?.abort();

    if (!val.trim()) {
      setNlResults(null);
      setNlQuery("");
      setNlLoading(false);
      setQueryMode(null);
      push({ q: "" }, { replace: true });
      return;
    }

    if (semanticSearchEnabled && isNLQuery(val)) {
      setQueryMode("semantic");
      debounceRef.current = setTimeout(() => runSemanticSearch(val), SEMANTIC_DEBOUNCE_MS);
    } else {
      setQueryMode(semanticSearchEnabled ? "keyword" : null);
      setNlResults(null);
      setNlQuery("");
      setNlLoading(false);
      debounceRef.current = setTimeout(() => push({ q: val.trim() }, { replace: true }), KEYWORD_DEBOUNCE_MS);
    }
  }

  async function runSemanticSearch(val: string) {
    const controller = new AbortController();
    semanticRef.current = controller;
    setNlLoading(true);
    setNlError(null);
    setNlQuery(val);
    push({ q: "" }, { replace: true }); // clear ilike filter while showing semantic results
    try {
      const res = await fetch("/api/sessions/semantic-search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ q: val, workspaceId: ws.id }),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => ({}))) as { sessions?: SemanticResult[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Search failed. Try again.");
      setNlResults(data.sessions ?? []);
    } catch (err) {
      if (controller.signal.aborted) return; // a newer query took over
      setNlResults([]);
      setNlError(err instanceof Error ? err.message : "Search failed. Try again.");
    } finally {
      if (semanticRef.current === controller) setNlLoading(false);
    }
  }

  function clearNl() {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    semanticRef.current?.abort();
    setNlLoading(false);
    setNlError(null);
    setNlResults(null);
    setNlQuery("");
    setQueryMode(null);
    setInputValue("");
    if (inputRef.current) inputRef.current.value = "";
    push({ q: "" });
  }

  return (
    <div>
      <div className="filter-stack">
        {/* Row 1: search */}
        <div className="filter-bar filter-search-bar">
          <div className="filter-search-wrap">
            <input
              ref={inputRef}
              className="filter-search"
              type="text"
              placeholder={semanticSearchEnabled
                ? (inputFocused ? "Search by name, room, or describe in plain English…" : "")
                : "Search by name or room…"}
              defaultValue={q}
              onChange={handleChange}
              onFocus={() => setInputFocused(true)}
              onBlur={() => setInputFocused(false)}
            />
            {!inputValue && !inputFocused && semanticSearchEnabled && <ExampleQueries />}
            {semanticSearchEnabled && queryMode && !nlLoading && (
              <span className="filter-search-mode">{queryMode}</span>
            )}
            {nlLoading && (
              <span className="filter-search-mode">searching…</span>
            )}
          </div>
        </div>

        {/* Row 2: status + date range (separate groups) */}
        <div className="filter-controls-row">
          <div className="filter-group">
            <div className="filter-pills">
              {STATUSES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  className={`pill${status === s.value ? " active" : ""}`}
                  onClick={() => push({ status: s.value })}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <DateRangeFilter defaultPeriod="all" navigate={(href) => startTransition(() => router.push(href))} />
          <div className="issue-filter" data-on={issue !== ""}>
            <Select label="Issues" value={issue} options={issueOptions} onChange={(v) => push({ issue: v })} />
          </div>
          {profile.testCallers.length > 0 && (
            <div className="filter-group">
              <button
                type="button"
                className={`pill${testsShown ? " active" : ""}`}
                aria-pressed={testsShown}
                disabled={!!q}
                title={q ? "Name searches always include test calls." : `Calls from ${profile.testCallers.join(", ")}`}
                onClick={() => push({ tests: tests ? "" : SHOW_TEST_CALLS })}
              >
                Test calls
              </button>
            </div>
          )}
          <SaveViewButton />
          {nlResults === null && <Pager page={page} total={total} totalPages={totalPages} />}
        </div>
      </div>

      {/* Semantic results — replaces the normal table when active */}
      {nlResults !== null ? (
        <div style={{ marginTop: 10 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
            <span style={{ fontSize: 12, color: "var(--muted)" }}>
              results for <strong style={{ color: "var(--text)" }}>"{nlQuery}"</strong>
              {" "}— {nlResults.length} match{nlResults.length !== 1 ? "es" : ""}
            </span>
            <button onClick={clearNl} className="btn" style={{ fontSize: 11, padding: "2px 8px" }}>Clear</button>
          </div>
          <div className="table-wrap">
            {nlError
              ? <div className="empty" role="alert" style={{ padding: "18px 16px" }}>{nlError}</div>
              : nlResults.length === 0
              ? <div className="empty" style={{ padding: "18px 16px" }}>No matching sessions found.</div>
              : <table>
                <thead>
                  <tr>
                    <th>{Person}</th>
                    <th>Status</th><th>Duration</th><th>Started</th><th>Match</th>
                  </tr>
                </thead>
                <tbody>
                  {nlResults.map((s) => (
                    <tr key={s.id} className="clickable" onClick={() => router.push(`${ws.path}/sessions/${s.id}`)}>
                      <td style={{ fontWeight: 600 }}>{s.candidate_name || "Unknown"}</td>
                      <td><span className={`badge dot ${statusBadgeClass(s.status)}`}>{s.status}</span></td>
                      <td>{fmtDuration(s.duration_sec)}</td>
                      <td className="muted"><LocalTime iso={s.started_at} /></td>
                      <td><span className="badge gray">{Math.round(s.similarity * 100)}%</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>}
          </div>
        </div>
      ) : (
        <div style={{ opacity: isPending ? 0.55 : 1, transition: "opacity 120ms" }} aria-busy={isPending}>
          <SessionsTable sessions={sessions} />
        </div>
      )}
    </div>
  );
}
