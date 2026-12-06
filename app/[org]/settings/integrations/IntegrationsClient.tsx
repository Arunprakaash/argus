"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import Select from "@/components/Select";
import { Dialog } from "@/components/Modal";
import Switch from "@/components/Switch";
import { CopyIcon, KeyIcon, MailIcon, PlusIcon, SearchIcon, WebhookIcon } from "@/components/icons";
import { fmtAgo } from "@/lib/format";
import { integrationsSettingsPath, mcpSettingsPath } from "@/lib/slug";
import {
  NOTIFY_EVENTS,
  type ApiKeyRow,
  type EmailSettings,
  type GenericWebhookSettings,
  type LiveKitSettings,
  type NotifyOn,
  type SemanticSearchSettings,
  type SlackSettings,
} from "@/lib/integration-types";
import { LiveKitIcon, SlackIcon } from "./integration-icons";
import { postJson, saveSetting, type Status } from "./integration-ui";
import { useWorkspace } from "@/components/workspace-context";
import { API_KEY_PRESETS, type ApiKeyPreset } from "@/lib/permissions";

// ── Alert channels ──────────────────────────────────────────────────────────
// Each channel stores { <destination field>, enabled, notify_on } under its own
// settings key. The page works on one normalised shape and maps back on save.

type ChannelId = "slack" | "email" | "webhook";
type Channel = { dest: string; enabled: boolean; notify_on: NotifyOn };

type ChannelSpec = {
  label: string;
  icon: ReactNode;
  settingKey: string;
  destField: "webhook_url" | "to" | "url";
  destLabel: string;
  placeholder: string;
  inputType: "url" | "email";
  hint?: ReactNode;
  test: { path: string; body: (dest: string) => unknown; ok: string };
  /** Short form of the destination for the column header. */
  short: (dest: string) => string;
};

const hostOf = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
};

const CHANNELS: Record<ChannelId, ChannelSpec> = {
  slack: {
    label: "Slack",
    icon: <SlackIcon size={18} />,
    settingKey: "slack_integration",
    destField: "webhook_url",
    destLabel: "Incoming webhook URL",
    placeholder: "https://hooks.slack.com/services/…",
    inputType: "url",
    test: { path: "/integrations/slack/test", body: (d) => ({ webhook_url: d }), ok: "Test sent. Check Slack." },
    short: () => "Incoming webhook",
  },
  email: {
    label: "Email",
    icon: <MailIcon size={18} />,
    settingKey: "email_integration",
    destField: "to",
    destLabel: "Send alerts to",
    placeholder: "qa@company.com",
    inputType: "email",
    hint: <>Sent with Resend. Needs <span className="mono">RESEND_API_KEY</span> on the server.</>,
    test: { path: "/integrations/email/test", body: (d) => ({ to: d }), ok: "Test email sent." },
    short: (d) => d,
  },
  webhook: {
    label: "Webhook",
    icon: <WebhookIcon size={18} />,
    settingKey: "generic_webhook_integration",
    destField: "url",
    destLabel: "Endpoint URL",
    placeholder: "https://your-service.com/hooks/argus",
    inputType: "url",
    hint: <>Receives a JSON <span className="mono">POST</span> with event <span className="mono">argus.session.alert</span>.</>,
    test: { path: "/integrations/webhook/test", body: (d) => ({ url: d }), ok: "Test payload delivered." },
    short: hostOf,
  },
};
const CHANNEL_IDS = Object.keys(CHANNELS) as ChannelId[];

const toChannel = (dest: string, s: { enabled: boolean; notify_on: NotifyOn }): Channel => ({ dest, enabled: s.enabled, notify_on: s.notify_on });
const toSetting = (id: ChannelId, c: Channel) => ({ [CHANNELS[id].destField]: c.dest, enabled: c.enabled, notify_on: c.notify_on });

const livekitProject = (url: string) => url.match(/projects\/([^/?#]+)/)?.[1] ?? (url ? hostOf(url) : "");

type Editing = ChannelId | "livekit" | "newKey" | null;

// ── Page ────────────────────────────────────────────────────────────────────

type WorkspaceOption = { slug: string; name: string };

/** Title, and which workspace's integrations these are (a picker when you're in more than one). */
export function IntegrationsHead({ orgSlug, current, workspaces }: { orgSlug: string; current: string; workspaces: WorkspaceOption[] }) {
  const router = useRouter();
  return (
    <div className="set-head int-head">
      <div>
        <h1 className="page">Integrations</h1>
        <p className="sub">Where alerts go, and what Argus connects to. Each workspace has its own.</p>
      </div>
      {workspaces.length > 1 && (
        <Select
          label="Workspace"
          value={current}
          options={workspaces.map((w) => ({ value: w.slug, label: w.name }))}
          onChange={(slug) => router.push(integrationsSettingsPath(orgSlug, slug))}
        />
      )}
    </div>
  );
}

export default function IntegrationsClient({
  workspaces,
  slack,
  email,
  webhook,
  livekit: initialLivekit,
  livekitPlans,
  semanticSearch: initialSemantic,
  apiKeys: initialApiKeys,
}: {
  /** This org's workspaces you're in, for the picker. */
  workspaces: WorkspaceOption[];
  slack: SlackSettings;
  email: EmailSettings;
  webhook: GenericWebhookSettings;
  livekit: LiveKitSettings;
  /** Plans on LiveKit's price list; empty when it couldn't be fetched. */
  livekitPlans: { id: string; name: string }[];
  semanticSearch: SemanticSearchSettings;
  apiKeys: ApiKeyRow[];
}) {
  const ws = useWorkspace();
  const [channels, setChannels] = useState<Record<ChannelId, Channel>>({
    slack: toChannel(slack.webhook_url, slack),
    email: toChannel(email.to, email),
    webhook: toChannel(webhook.url, webhook),
  });
  const [livekit, setLivekit] = useState(initialLivekit);
  const [semantic, setSemantic] = useState(initialSemantic);
  const [apiKeys, setApiKeys] = useState(initialApiKeys);
  const [editing, setEditing] = useState<Editing>(null);
  const [toast, setToast] = useState<Status>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  /** Save a settings row; on failure undo the optimistic change. */
  async function persist(key: string, value: unknown, rollback: () => void, okMsg = "Saved") {
    const ok = await saveSetting(ws.id, key, value);
    if (!ok) rollback();
    setToast(ok ? { type: "ok", msg: okMsg } : { type: "err", msg: "Couldn't save. Try again." });
    return ok;
  }

  function updateChannel(id: ChannelId, next: Channel, okMsg?: string) {
    const prev = channels[id];
    setChannels((c) => ({ ...c, [id]: next }));
    return persist(CHANNELS[id].settingKey, toSetting(id, next), () => setChannels((c) => ({ ...c, [id]: prev })), okMsg);
  }

  async function revokeKey(k: ApiKeyRow) {
    if (!window.confirm(`Revoke “${k.name}”? Anything using this key stops working.`)) return;
    const r = await postJson(`/api/workspaces/${ws.id}/api-keys`, { id: k.id }, "DELETE");
    if (r.ok) setApiKeys((keys) => keys.filter((x) => x.id !== k.id));
    setToast(r.ok ? { type: "ok", msg: "Key revoked" } : { type: "err", msg: String(r.data.error ?? "Couldn't revoke the key.") });
  }

  const project = livekitProject(livekit.dashboard_url);
  const planName = livekitPlans.find((p) => p.id === livekit.plan)?.name ?? livekit.plan;

  return (
    <div className="content set">
      <IntegrationsHead orgSlug={ws.org.slug} current={ws.slug} workspaces={workspaces} />

      {/* Alerts: one grid instead of the same checklist per channel */}
      <section className="ig-sec">
        <div className="ig-sec-h">
          <h2>Alerts</h2>
        </div>
        <div className="card ig-matrix-wrap">
          <table className="ig-matrix">
            <thead>
              <tr>
                <th className="ig-ev-h">Send when</th>
                {CHANNEL_IDS.map((id) => {
                  const spec = CHANNELS[id];
                  const c = channels[id];
                  return (
                    <th key={id}>
                      <div className="ig-ch">
                        <div className="ig-ch-n">{spec.icon}<span>{spec.label}</span></div>
                        {c.dest ? (
                          <div className="ig-ch-ctl">
                            <Switch
                              checked={c.enabled}
                              label={`${spec.label} alerts`}
                              onChange={(v) => updateChannel(id, { ...c, enabled: v }, `${spec.label} alerts ${v ? "on" : "off"}`)}
                            />
                            <button type="button" className="link-btn" onClick={() => setEditing(id)}>Edit</button>
                          </div>
                        ) : (
                          <button type="button" className="btn ig-setup" onClick={() => setEditing(id)}>Set up</button>
                        )}
                        <div className="ig-ch-d" title={c.dest || undefined}>{c.dest ? spec.short(c.dest) : "Not set up"}</div>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {NOTIFY_EVENTS.map((ev) => (
                <tr key={ev.key}>
                  <th scope="row" title={ev.detail}>{ev.label}</th>
                  {CHANNEL_IDS.map((id) => {
                    const c = channels[id];
                    return (
                      <td key={id} className={c.dest && c.enabled ? "" : "off"}>
                        {c.dest ? (
                          <Switch
                            checked={c.notify_on[ev.key]}
                            disabled={!c.enabled}
                            label={`${CHANNELS[id].label}: ${ev.label}`}
                            onChange={(v) => updateChannel(id, { ...c, notify_on: { ...c.notify_on, [ev.key]: v } })}
                          />
                        ) : (
                          <span className="ig-na" aria-label="Not set up">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="ig-sec">
        <div className="ig-sec-h">
          <h2>Connections</h2>
        </div>
        <div className="card ig-list">
          <Row
            icon={<LiveKitIcon size={18} />}
            title="LiveKit"
            sub="Open sessions in LiveKit Cloud from alerts; price usage with your plan"
            value={project || planName
              ? <span><span className="mono">{project || "No project"}</span>{planName && <span className="muted"> · {planName} plan</span>}</span>
              : <span className="muted">Not set</span>}
            action={<button type="button" className="btn" onClick={() => setEditing("livekit")}>{livekit.dashboard_url ? "Edit" : "Set up"}</button>}
          />
          <Row
            icon={<SearchIcon size={18} />}
            title="Semantic search"
            sub="Index transcripts so search understands meaning"
            value={<span className="muted">{semantic.enabled ? "On" : "Off"}</span>}
            action={
              <Switch
                checked={semantic.enabled}
                label="Semantic search"
                onChange={(v) => {
                  const prev = semantic;
                  setSemantic({ enabled: v });
                  persist("semantic_search", { enabled: v }, () => setSemantic(prev), `Semantic search ${v ? "on" : "off"}`);
                }}
              />
            }
          />
        </div>
      </section>

      <section className="ig-sec">
        <div className="ig-sec-h">
          <h2>API keys</h2>
          <p>For scripts and services. AI apps can <Link href={mcpSettingsPath(ws.org.slug)}>connect with MCP</Link> instead.</p>
          <button type="button" className="btn" onClick={() => setEditing("newKey")}><PlusIcon size={14} /> New key</button>
        </div>
        <div className="card ig-list">
          {apiKeys.length === 0 ? (
            <div className="ig-empty">No keys yet.</div>
          ) : (
            apiKeys.map((k) => (
              <Row
                key={k.id}
                icon={<KeyIcon size={18} />}
                title={k.name}
                sub={<span><span className="mono">{k.key_prefix}…</span> · {keyPresetTitle(k.scopes)}</span>}
                value={<span className="muted" suppressHydrationWarning>Created {fmtAgo(k.created_at)} · used {fmtAgo(k.last_used_at)}</span>}
                action={<button type="button" className="btn" onClick={() => revokeKey(k)}>Revoke</button>}
              />
            ))
          )}
        </div>
      </section>

      {editing && editing in CHANNELS && (
        <ChannelDialog
          id={editing as ChannelId}
          channel={channels[editing as ChannelId]}
          onClose={() => setEditing(null)}
          onSave={(next) => updateChannel(editing as ChannelId, next, `${CHANNELS[editing as ChannelId].label} saved`)}
        />
      )}
      {editing === "livekit" && (
        <LiveKitDialog
          settings={livekit}
          plans={livekitPlans}
          onClose={() => setEditing(null)}
          onSave={(next) => {
            const prev = livekit;
            setLivekit(next);
            return persist("livekit_integration", next, () => setLivekit(prev), "LiveKit saved");
          }}
        />
      )}
      {editing === "newKey" && (
        <NewKeyDialog onClose={() => setEditing(null)} onCreated={(row) => setApiKeys((keys) => [row, ...keys])} />
      )}

      {toast && <div className={`toast ${toast.type}`} role="status">{toast.msg}</div>}
    </div>
  );
}

// ── Pieces ──────────────────────────────────────────────────────────────────

function Row({ icon, title, sub, value, action }: { icon: ReactNode; title: ReactNode; sub: ReactNode; value: ReactNode; action: ReactNode }) {
  return (
    <div className="ig-row">
      <span className="ig-row-ic">{icon}</span>
      <div className="ig-row-t">
        <div className="ig-row-n">{title}</div>
        <div className="ig-row-s">{sub}</div>
      </div>
      <div className="ig-row-v">{value}</div>
      <div className="ig-row-a">{action}</div>
    </div>
  );
}

function StatusLine({ status }: { status: Status }) {
  return status ? <div className={`ig-status ${status.type}`}>{status.msg}</div> : null;
}

function ChannelDialog({ id, channel, onClose, onSave }: { id: ChannelId; channel: Channel; onClose: () => void; onSave: (c: Channel) => Promise<boolean> }) {
  const ws = useWorkspace();
  const spec = CHANNELS[id];
  const [dest, setDest] = useState(channel.dest);
  // A channel being set up for the first time starts switched on.
  const [enabled, setEnabled] = useState(channel.dest ? channel.enabled : true);
  const [busy, setBusy] = useState<"test" | "save" | null>(null);
  const [status, setStatus] = useState<Status>(null);

  async function test() {
    setBusy("test");
    setStatus(null);
    const r = await postJson(`/api/workspaces/${ws.id}${spec.test.path}`, spec.test.body(dest.trim()));
    setBusy(null);
    setStatus(r.ok ? { type: "ok", msg: spec.test.ok } : { type: "err", msg: String(r.data.error ?? "Test failed.") });
  }

  async function save() {
    setBusy("save");
    const ok = await onSave({ ...channel, dest: dest.trim(), enabled });
    setBusy(null);
    if (ok) onClose();
  }

  return (
    <Dialog
      onClose={onClose}
      title={spec.label}
      icon={spec.icon}
      footer={
        <>
          <button type="button" className="btn" onClick={test} disabled={busy !== null || !dest.trim()}>{busy === "test" ? "Sending…" : "Send test"}</button>
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy !== null}>{busy === "save" ? "Saving…" : "Save"}</button>
        </>
      }
    >
      <label className="field-group">
        <span className="field-label">{spec.destLabel}</span>
        <input className="inp" type={spec.inputType} value={dest} placeholder={spec.placeholder} onChange={(e) => setDest(e.target.value)} autoFocus />
        {spec.hint && <span className="field-hint">{spec.hint}</span>}
      </label>
      <div className="modal-row">
        <div>
          <div className="modal-row-t">Send alerts</div>
          <div className="field-hint">Choose the events in the Alerts table.</div>
        </div>
        <Switch checked={enabled} onChange={setEnabled} label="Send alerts" />
      </div>
      <StatusLine status={status} />
    </Dialog>
  );
}

function LiveKitDialog({ settings, plans, onClose, onSave }: {
  settings: LiveKitSettings;
  plans: { id: string; name: string }[];
  onClose: () => void;
  onSave: (next: LiveKitSettings) => Promise<boolean>;
}) {
  const [value, setValue] = useState(settings.dashboard_url);
  const [plan, setPlan] = useState(settings.plan);
  const [saving, setSaving] = useState(false);
  return (
    <Dialog
      onClose={onClose}
      title="LiveKit"
      icon={<LiveKitIcon size={18} />}
      footer={
        <>
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              const ok = await onSave({ dashboard_url: value.trim(), plan });
              setSaving(false);
              if (ok) onClose();
            }}
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </>
      }
    >
      <label className="field-group">
        <span className="field-label">Project dashboard URL</span>
        <input className="inp" type="url" value={value} placeholder="https://cloud.livekit.io/projects/p_…" onChange={(e) => setValue(e.target.value)} autoFocus />
        <span className="field-hint">Your project page in LiveKit Cloud. Alert links use the LiveKit session id (<span className="mono">RM_…</span>).</span>
      </label>
      <div className="field-group">
        <span className="field-label">Plan</span>
        <Select block label="Plan" value={plan} onChange={setPlan} disabled={!plans.length} options={[
          { value: "", label: "Not set" },
          ...plans.map((p) => ({ value: p.id, label: p.name })),
          ...(plan && !plans.some((p) => p.id === plan) ? [{ value: plan, label: plan }] : []),
        ]} />
        <span className="field-hint">
          {plans.length
            ? "Costs use LiveKit's published prices for this plan, applied to the usage LiveKit reports per session."
            : "LiveKit's price list is unavailable right now, so plans can't be listed."}
        </span>
      </div>
    </Dialog>
  );
}

/** Which preset a key's scopes match, for its row in the list. */
function keyPresetTitle(scopes: string[]): string {
  const preset = (Object.values(API_KEY_PRESETS) as { title: string; scopes: string[] }[])
    .find((p) => p.scopes.length === scopes.length && p.scopes.every((s) => scopes.includes(s)));
  return preset?.title ?? scopes.join(", ");
}

function NewKeyDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (row: ApiKeyRow) => void }) {
  const ws = useWorkspace();
  const [name, setName] = useState("");
  const [preset, setPreset] = useState<ApiKeyPreset>("read");
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [copied, setCopied] = useState(false);

  async function create() {
    setBusy(true);
    setStatus(null);
    const r = await postJson(`/api/workspaces/${ws.id}/api-keys`, { name: name.trim(), preset });
    setBusy(false);
    if (!r.ok) {
      setStatus({ type: "err", msg: String(r.data.error ?? "Couldn't create the key.") });
      return;
    }
    setKey(String(r.data.key));
    onCreated(r.data.api_key as ApiKeyRow);
  }

  return (
    <Dialog
      onClose={onClose}
      title="New API key"
      icon={<KeyIcon size={18} />}
      footer={
        <>
          <span className="grow" />
          {key ? (
            <button type="button" className="btn btn-primary" onClick={onClose}>Done</button>
          ) : (
            <>
              <button type="button" className="btn" onClick={onClose}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={create} disabled={busy || !name.trim()}>{busy ? "Creating…" : "Create key"}</button>
            </>
          )}
        </>
      }
    >
      {key ? (
        <div className="field-group">
          <span className="field-label">Your key</span>
          <div className="ig-key">
            <code>{key}</code>
            <button
              type="button"
              className="btn"
              onClick={async () => {
                await navigator.clipboard.writeText(key);
                setCopied(true);
              }}
            >
              <CopyIcon size={14} /> {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <span className="field-hint">Copy it now. It won&apos;t be shown again. Send it as <span className="mono">Authorization: Bearer …</span></span>
        </div>
      ) : (
        <label className="field-group">
          <span className="field-label">Name</span>
          <input className="inp" value={name} placeholder="e.g. BI pipeline" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && name.trim() && create()} autoFocus />
          <span className="field-hint">So you can tell keys apart later.</span>
        </label>
      )}
      {!key && (
        <div className="field-group">
          <span className="field-label">Access</span>
          {(Object.keys(API_KEY_PRESETS) as ApiKeyPreset[]).map((id) => (
            <label key={id} className="ig-radio">
              <input type="radio" name="preset" checked={preset === id} onChange={() => setPreset(id)} />
              <span>
                <b>{API_KEY_PRESETS[id].title}</b>
                <span className="field-hint">{API_KEY_PRESETS[id].info}</span>
              </span>
            </label>
          ))}
        </div>
      )}
      <StatusLine status={status} />
    </Dialog>
  );
}
