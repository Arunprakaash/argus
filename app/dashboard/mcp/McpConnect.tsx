"use client";

import { useState } from "react";
import type { ClientGuide } from "@/lib/mcp/clients";

/** Renders `code` spans inside a step. */
function Step({ text }: { text: string }) {
  return <>{text.split("`").map((part, i) => (i % 2 ? <code key={i} className="mcp-inline">{part}</code> : part))}</>;
}

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn mcp-copy"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? "Copied" : label}
    </button>
  );
}

export default function McpConnect({ guides }: { guides: ClientGuide[] }) {
  const [active, setActive] = useState(guides[0]?.id);
  const guide = guides.find((g) => g.id === active) ?? guides[0];

  return (
    <div className="card">
      <div className="card-h">Connect a client</div>
      <div className="tabbar mcp-tabs" role="tablist">
        {guides.map((g) => (
          <button key={g.id} role="tab" aria-selected={g.id === guide.id} className={`tab${g.id === guide.id ? " active" : ""}`} onClick={() => setActive(g.id)}>
            {g.label}
          </button>
        ))}
      </div>
      <div className="card-b mcp-guide" role="tabpanel">
        {guide.install && (
          <a className="btn btn-primary mcp-install" href={guide.install.href}>{guide.install.label}</a>
        )}
        <ol className="mcp-steps">
          {guide.steps.map((s, i) => <li key={i}><Step text={s} /></li>)}
        </ol>
        {guide.snippet && (
          <div className="mcp-code">
            <div className="mcp-code-h">
              <span>{guide.snippet.caption}</span>
              <CopyButton value={guide.snippet.code} />
            </div>
            <pre>{guide.snippet.code}</pre>
          </div>
        )}
      </div>
    </div>
  );
}
