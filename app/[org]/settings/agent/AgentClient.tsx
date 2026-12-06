"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import Select from "@/components/Select";
import Switch from "@/components/Switch";
import { PlusIcon, TrashIcon } from "@/components/icons";
import { PRESET_NAMES, PRESET_SUMMARIES, PRESETS, PROFILE_LIMITS, type AgentProfile, type PresetId, type Terms } from "@/lib/agent-profile";
import { DEFAULT_RECORDING_FIELD, DEFAULT_RECORDING_REGION, type RecordingSourceView } from "@/lib/recording-source";
import { postJson, type Status } from "../integrations/integration-ui";

// The form edits rows and lines; the saved setting is the preset plus the sections that differ.

type ToolRow = { name: string; label: string; flag: string };
type Form = {
  tools: ToolRow[];
  completion: { on: boolean; tool: string; pattern: string };
  coverage: boolean;
  judge: { on: boolean; tool: string; pattern: string };
  intro: string;
  correct: string;
  issues: { category: string; description: string }[];
  terms: Terms;
};

function toForm(p: AgentProfile): Form {
  return {
    tools: Object.entries(p.tools).map(([name, t]) => ({ name, label: t.label, flag: t.flag ?? "" })),
    completion: { on: !!p.completion, tool: p.completion?.tool ?? "", pattern: p.completion?.failedPattern ?? "" },
    coverage: p.coverage,
    judge: { on: !!p.judge, tool: p.judge?.tool ?? "", pattern: p.judge?.missingPattern ?? "" },
    intro: p.review.intro,
    correct: p.review.correct.join("\n"),
    issues: p.review.issues.map((i) => ({ ...i })),
    terms: { ...p.terms },
  };
}

function toProfile(f: Form): AgentProfile {
  return {
    tools: Object.fromEntries(
      f.tools.filter((t) => t.name.trim()).map((t) => [t.name.trim(), t.flag.trim() ? { label: t.label, flag: t.flag.trim() } : { label: t.label }]),
    ),
    completion: f.completion.on ? { tool: f.completion.tool.trim(), failedPattern: f.completion.pattern } : null,
    coverage: f.coverage,
    judge: f.judge.on ? { tool: f.judge.tool.trim(), missingPattern: f.judge.pattern } : null,
    review: {
      intro: f.intro,
      correct: f.correct.split("\n").map((l) => l.trim()).filter(Boolean),
      issues: f.issues.filter((i) => i.category.trim() || i.description.trim()).map((i) => ({ category: i.category.trim(), description: i.description })),
    },
    terms: {
      person: f.terms.person.trim().toLowerCase(),
      conversation: f.terms.conversation.trim().toLowerCase(),
      agent: f.terms.agent.trim().toLowerCase(),
    },
  };
}

const TERM_FIELDS: { key: keyof Terms; label: string; hint: string }[] = [
  { key: "person", label: "Person on the call", hint: "e.g. candidate, caller, customer" },
  { key: "conversation", label: "One session", hint: "e.g. interview, call" },
  { key: "agent", label: "The agent, in AI checks", hint: "e.g. interviewer, agent" },
];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export default function AgentClient({ workspaceId, preset: savedPreset, profile: savedProfile, recording }: {
  workspaceId: string;
  preset: PresetId;
  profile: AgentProfile;
  recording: RecordingSourceView;
}) {
  const router = useRouter();
  const [preset, setPreset] = useState(savedPreset);
  const [form, setForm] = useState(() => toForm(savedProfile));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  const profile = useMemo(() => toProfile(form), [form]);
  const base = PRESETS[preset];
  const dirty = preset !== savedPreset || !same(profile, savedProfile);
  const edited = (k: keyof AgentProfile) => !same(profile[k], base[k]);
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));

  function choosePreset(next: PresetId) {
    if (next === preset) return;
    if (!same(profile, base) && !window.confirm(`Switch to ${PRESET_NAMES[next]}? Your edits below are replaced by its settings.`)) return;
    setPreset(next);
    setForm(toForm(PRESETS[next]));
  }

  async function save() {
    setBusy(true);
    setStatus(null);
    const r = await postJson(`/api/workspaces/${workspaceId}/settings`, { key: "agent_profile", value: { preset, profile } });
    setBusy(false);
    if (!r.ok) return setStatus({ type: "err", msg: String(r.data.error ?? "Couldn't save.") });
    setStatus({ type: "ok", msg: "Saved. New sessions use it; analysis picks it up within a minute." });
    router.refresh();
  }

  const toolNames = form.tools.map((t) => t.name.trim()).filter(Boolean);

  return (
    <>
      <Section title="Agent type" sub="A starting point for the settings below. Edits are saved on top of it.">
        <div className="card ag-card">
          <div className="ag-line">
            <div>
              <div className="ag-n">Preset</div>
              <div className="ag-s">{PRESET_SUMMARIES[preset]}</div>
            </div>
            <Select
              label="Preset"
              value={preset}
              options={(Object.keys(PRESETS) as PresetId[]).map((id) => ({ value: id, label: PRESET_NAMES[id] }))}
              onChange={choosePreset}
            />
          </div>
        </div>
      </Section>

      <Section title="Words" sub="What to call the person on the call and the call itself, across the app, alerts and AI checks." edited={edited("terms")}>
        <div className="card ag-card">
          <div className="ag-grid2">
            {TERM_FIELDS.map(({ key, label, hint }) => (
              <label className="field-group" key={key}>
                <span className="field-label">{label}</span>
                <input
                  className="inp"
                  value={form.terms[key]}
                  maxLength={PROFILE_LIMITS.term}
                  placeholder={base.terms[key]}
                  onChange={(e) => set({ terms: { ...form.terms, [key]: e.target.value } })}
                />
                <span className="field-hint">{hint}</span>
              </label>
            ))}
          </div>
        </div>
      </Section>

      <Section
        title="Tools"
        sub="Function calls your agent makes. Name them so the transcript and timeline read well; give one a flag type to raise a flag each time it's called. Tools not listed show by their own name."
        edited={edited("tools")}
      >
        <div className="card ag-card">
          {form.tools.length > 0 && (
            <div className="ag-trow ag-th" aria-hidden>
              <span>Tool name</span><span>Shows as</span><span>Raises flag</span><span />
            </div>
          )}
          {form.tools.map((t, i) => {
            const patch = (p: Partial<ToolRow>) => set({ tools: form.tools.map((x, j) => (j === i ? { ...x, ...p } : x)) });
            return (
              <div className="ag-trow" key={i}>
                <input className="inp mono" aria-label="Tool name" placeholder="end_call" value={t.name} maxLength={PROFILE_LIMITS.name} onChange={(e) => patch({ name: e.target.value })} />
                <input className="inp" aria-label="Shows as" placeholder="Call ended" value={t.label} maxLength={PROFILE_LIMITS.label} onChange={(e) => patch({ label: e.target.value })} />
                <input className="inp mono" aria-label="Raises flag" placeholder="none" value={t.flag} maxLength={40} onChange={(e) => patch({ flag: e.target.value })} />
                <button type="button" className="icon-btn" aria-label={`Remove ${t.name || "tool"}`} onClick={() => set({ tools: form.tools.filter((_, j) => j !== i) })}>
                  <TrashIcon size={14} />
                </button>
              </div>
            );
          })}
          {form.tools.length === 0 && <div className="ag-empty">No tools named yet.</div>}
          <div className="ag-foot">
            <button type="button" className="btn" disabled={form.tools.length >= PROFILE_LIMITS.tools} onClick={() => set({ tools: [...form.tools, { name: "", label: "", flag: "" }] })}>
              <PlusIcon size={14} /> Add tool
            </button>
          </div>
        </div>
      </Section>

      <Section title="Completion" sub="How Argus decides a call finished. Without a tool, LiveKit's close reason decides." edited={edited("completion")}>
        <div className="card ag-card">
          <Toggle
            title="A tool call marks the call complete"
            sub="Unless the tool's output matches the pattern, e.g. the agent was told to go back."
            checked={form.completion.on}
            onChange={(on) => set({ completion: { ...form.completion, on } })}
          />
          {form.completion.on && (
            <ToolPattern
              tools={toolNames}
              tool={form.completion.tool}
              pattern={form.completion.pattern}
              patternLabel="Not complete when output matches"
              onChange={(tool, pattern) => set({ completion: { on: true, tool, pattern } })}
            />
          )}
        </div>
      </Section>

      <Section title="Question coverage" sub="For sessions with fixed questions: check every question was asked." edited={edited("coverage") || edited("judge")}>
        <div className="card ag-card">
          <Toggle
            title="Re-check question coverage"
            sub="An AI pass reads the transcript and lists fixed questions the agent never asked."
            checked={form.coverage}
            onChange={(coverage) => set({ coverage })}
          />
          {form.coverage && (
            <>
              <Toggle
                title="The agent judges its own coverage"
                sub="Argus compares the agent's verdict with its re-check and shows when they disagree."
                checked={form.judge.on}
                onChange={(on) => set({ judge: { ...form.judge, on } })}
              />
              {form.judge.on && (
                <ToolPattern
                  tools={toolNames}
                  tool={form.judge.tool}
                  pattern={form.judge.pattern}
                  patternLabel="Found unasked questions when output matches"
                  onChange={(tool, pattern) => set({ judge: { on: true, tool, pattern } })}
                />
              )}
            </>
          )}
        </div>
      </Section>

      <Section title="AI review" sub="The rules the issue detector checks each transcript against." edited={edited("review")}>
        <div className="card ag-card">
          <label className="field-group">
            <span className="field-label">Who is being reviewed</span>
            <textarea className="inp" rows={4} value={form.intro} maxLength={PROFILE_LIMITS.intro} onChange={(e) => set({ intro: e.target.value })} />
          </label>
          <label className="field-group">
            <span className="field-label">Intended behaviour, never flagged</span>
            <textarea className="inp" rows={6} value={form.correct} placeholder="One per line" onChange={(e) => set({ correct: e.target.value })} />
            <span className="field-hint">One per line, up to {PROFILE_LIMITS.rules}.</span>
          </label>
          <div className="field-group">
            <span className="field-label">Issues to flag</span>
            {form.issues.map((iss, i) => {
              const patch = (p: Partial<typeof iss>) => set({ issues: form.issues.map((x, j) => (j === i ? { ...x, ...p } : x)) });
              return (
                <div className="ag-irow" key={i}>
                  <input className="inp mono" aria-label="Category" placeholder="category" value={iss.category} maxLength={40} onChange={(e) => patch({ category: e.target.value })} />
                  <textarea className="inp" aria-label="What counts" rows={2} value={iss.description} maxLength={PROFILE_LIMITS.rule} onChange={(e) => patch({ description: e.target.value })} />
                  <button type="button" className="icon-btn" aria-label={`Remove ${iss.category || "issue"}`} onClick={() => set({ issues: form.issues.filter((_, j) => j !== i) })}>
                    <TrashIcon size={14} />
                  </button>
                </div>
              );
            })}
            <div>
              <button type="button" className="btn" disabled={form.issues.length >= PROFILE_LIMITS.rules} onClick={() => set({ issues: [...form.issues, { category: "", description: "" }] })}>
                <PlusIcon size={14} /> Add issue
              </button>
            </div>
          </div>
        </div>
      </Section>

      <div className="ag-bar">
        <button type="button" className="btn btn-primary" disabled={busy || !dirty} onClick={save}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="btn" disabled={busy || same(profile, base)} onClick={() => setForm(toForm(base))}>
          Reset to {PRESET_NAMES[preset]}
        </button>
        {status && <span className={`set-msg${status.type === "err" ? " err" : ""}`}>{status.msg}</span>}
      </div>

      <RecordingSection workspaceId={workspaceId} saved={recording} />
    </>
  );
}

function Section({ title, sub, edited, children }: { title: string; sub: string; edited?: boolean; children: ReactNode }) {
  return (
    <section className="ig-sec">
      <div className="ig-sec-h">
        <h2>{title}</h2>
        {edited && <span className="set-chip static" title="Differs from the preset">Edited</span>}
        <p>{sub}</p>
      </div>
      {children}
    </section>
  );
}

function Toggle({ title, sub, checked, onChange }: { title: string; sub: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="ag-line">
      <div>
        <div className="ag-n">{title}</div>
        <div className="ag-s">{sub}</div>
      </div>
      <Switch checked={checked} label={title} onChange={onChange} />
    </div>
  );
}

function ToolPattern({ tools, tool, pattern, patternLabel, onChange }: {
  tools: string[];
  tool: string;
  pattern: string;
  patternLabel: string;
  onChange: (tool: string, pattern: string) => void;
}) {
  const listId = `ag-tools-${patternLabel.length}`;
  return (
    <div className="ag-grid2">
      <label className="field-group">
        <span className="field-label">Tool</span>
        <input className="inp mono" list={listId} value={tool} maxLength={PROFILE_LIMITS.name} onChange={(e) => onChange(e.target.value, pattern)} />
        <datalist id={listId}>{tools.map((t) => <option key={t} value={t} />)}</datalist>
      </label>
      <label className="field-group">
        <span className="field-label">{patternLabel}</span>
        <input className="inp mono" value={pattern} maxLength={PROFILE_LIMITS.pattern} placeholder="missing|not asked" onChange={(e) => onChange(tool, e.target.value)} />
        <span className="field-hint">A case-insensitive regular expression.</span>
      </label>
    </div>
  );
}

/** Where call videos live. Saved separately: it holds a secret the browser never gets back. */
function RecordingSection({ workspaceId, saved }: { workspaceId: string; saved: RecordingSourceView }) {
  const router = useRouter();
  const [v, setV] = useState({ bucket: saved.bucket, region: saved.region, field: saved.field, access_key_id: saved.access_key_id, secret_access_key: "" });
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const dirty = v.secret_access_key !== "" || (["bucket", "region", "field", "access_key_id"] as const).some((k) => v[k] !== saved[k]);
  const ready = !!(saved.bucket && saved.access_key_id && saved.has_secret);
  const set = (patch: Partial<typeof v>) => setV((x) => ({ ...x, ...patch }));

  async function save(value: typeof v) {
    setBusy(true);
    setStatus(null);
    const r = await postJson(`/api/workspaces/${workspaceId}/settings`, { key: "recording_source", value });
    setBusy(false);
    if (!r.ok) return setStatus({ type: "err", msg: String(r.data.error ?? "Couldn't save.") });
    setV((x) => ({ ...x, ...value, secret_access_key: "" }));
    setStatus({ type: "ok", msg: "Saved." });
    router.refresh();
  }

  return (
    <Section title="Call recordings" sub="The S3 bucket your agent uploads call videos to. Argus signs short-lived playback links with a read-only key you add here.">
      <div className="card ag-card">
        <div className="ag-line">
          <div>
            <div className="ag-n">Video playback</div>
            <div className="ag-s">
              {ready ? `On: videos from ${saved.bucket} play beside the transcript.`
                : saved.bucket ? "Add an access key to play videos from this bucket."
                : "Off. Sessions show the transcript only."}
            </div>
          </div>
          <span className={`badge dot ${ready ? "green" : "gray"}`}>{ready ? "On" : "Off"}</span>
        </div>
        <div className="ag-grid2">
          <label className="field-group">
            <span className="field-label">Bucket</span>
            <input className="inp mono" value={v.bucket} placeholder="my-call-videos" onChange={(e) => set({ bucket: e.target.value })} />
          </label>
          <label className="field-group">
            <span className="field-label">Region</span>
            <input className="inp mono" value={v.region} placeholder={DEFAULT_RECORDING_REGION} onChange={(e) => set({ region: e.target.value })} />
          </label>
          <label className="field-group">
            <span className="field-label">Metadata field</span>
            <input className="inp mono" value={v.field} placeholder={DEFAULT_RECORDING_FIELD} onChange={(e) => set({ field: e.target.value })} />
            <span className="field-hint">The session metadata key holding the video&apos;s S3 URL.</span>
          </label>
          <label className="field-group">
            <span className="field-label">Access key ID</span>
            <input className="inp mono" value={v.access_key_id} autoComplete="off" onChange={(e) => set({ access_key_id: e.target.value })} />
          </label>
          <label className="field-group">
            <span className="field-label">Secret access key</span>
            <input
              className="inp mono"
              type="password"
              autoComplete="new-password"
              value={v.secret_access_key}
              placeholder={saved.has_secret ? "Saved. Leave blank to keep it" : ""}
              onChange={(e) => set({ secret_access_key: e.target.value })}
            />
            <span className="field-hint">Use a key that can only read this bucket (s3:GetObject).</span>
          </label>
        </div>
        <div className="ag-foot">
          <button type="button" className="btn btn-primary" disabled={busy || !dirty} onClick={() => save(v)}>{busy ? "Saving…" : "Save recordings"}</button>
          {saved.bucket && (
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => window.confirm("Turn off video playback and remove the saved key?") && save({ ...v, bucket: "", access_key_id: "", secret_access_key: "" })}>
              Turn off
            </button>
          )}
          {status && <span className={`set-msg${status.type === "err" ? " err" : ""}`}>{status.msg}</span>}
        </div>
      </div>
    </Section>
  );
}
