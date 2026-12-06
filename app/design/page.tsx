import Link from "next/link";
import Swatch from "@/components/Swatch";
import { RAMPS, TOKEN_GROUPS } from "@/lib/design-tokens";

export const metadata = { title: "Colour system · Argus" };

const THEMES = ["light", "dark"] as const;
const STATUSES = ["success", "warning", "danger", "info"] as const;

/** A small slice of the app built only from semantic tokens, in one theme. */
function Preview({ theme }: { theme: (typeof THEMES)[number] }) {
  return (
    <div data-theme={theme} className="ds-preview">
      <div className="ds-p-side">
        <div className="ds-p-brand">Argus</div>
        <div className="ds-p-nav active">Sessions</div>
        <div className="ds-p-nav">Analytics</div>
        <div className="ds-p-nav">Inbox <span className="nav-count">2</span></div>
      </div>
      <div className="ds-p-main">
        <div className="ds-p-top">Sessions <span className="ds-p-sep">/</span> room_2</div>
        <div className="ds-p-body">
          <div className="card ds-p-card">
            <div className="ds-p-h">Candidate 2</div>
            <p className="ds-p-t">
              Agent repeated Q3. Can you check, <span className="mention me">@you</span>?
            </p>
            <p className="ds-p-m">Muted text for labels and metadata.</p>
            <div className="ds-p-row">
              <button type="button" className="btn btn-primary">Save</button>
              <button type="button" className="btn">Cancel</button>
              <span className="live-banner"><span className="live-dot" />Live</span>
            </div>
            <div className="ds-p-row">
              {STATUSES.map((s) => (
                <span key={s} className="ds-status" style={{ background: `var(--${s}-tint)`, color: `var(--${s}-ink)` }}>
                  <i style={{ background: `var(--${s})` }} />{s}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Reference for the colour tokens in app/globals.css, rendered from the live CSS. */
export default function DesignPage() {
  return (
    <main className="ds">
      <Link href="/" className="back">← Back to Argus</Link>
      <h1>Colour system</h1>
      <p className="ds-lead">
        Two layers. Components use the <b>semantic tokens</b>; the <b>ramps</b> underneath keep every shade in one
        family. Everything here is drawn from <code>app/globals.css</code>, so it never drifts.
      </p>

      <h2>In use</h2>
      <div className="ds-previews">
        {THEMES.map((t) => <Preview key={t} theme={t} />)}
      </div>

      <h2>Semantic tokens</h2>
      {TOKEN_GROUPS.map((g) => (
        <section key={g.title} className="ds-group">
          <h3>{g.title}</h3>
          <p className="ds-note">{g.note}</p>
          <div className="table-wrap">
            <table className="ds-table">
              <thead>
                <tr><th>Token</th><th>Light</th><th>Dark</th><th>Use</th></tr>
              </thead>
              <tbody>
                {g.tokens.map((t) => (
                  <tr key={t.name}>
                    <td><code>--{t.name}</code></td>
                    {THEMES.map((th) => (
                      <td key={th} data-theme={th} className="ds-cell"><Swatch token={t.name} kind={t.kind} /></td>
                    ))}
                    <td className="ds-use">{t.use}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <h2>Ramps</h2>
      {RAMPS.map((r) => (
        <section key={r.name} className="ds-group">
          <h3>{r.name}</h3>
          <p className="ds-note">{r.use}</p>
          <div className="ds-ramp">
            {r.steps.map((s) => (
              <div key={s} className="ds-step">
                <Swatch token={`${r.name}-${s}`} />
                <span>{s}</span>
              </div>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}
