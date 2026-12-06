"use client";

import { useState, type ReactNode } from "react";
import { CheckIcon, CopyIcon, PlugIcon } from "@/components/icons";
import type { ClientGuide } from "@/lib/mcp/clients";
import { ClaudeCodeLogo, ClaudeLogo, CursorLogo, VSCodeLogo } from "@/components/client-logos";

const CLIENT_ICON: Record<ClientGuide["id"], ReactNode> = {
  claude: <ClaudeLogo />,
  "claude-code": <ClaudeCodeLogo />,
  cursor: <CursorLogo />,
  vscode: <VSCodeLogo />,
  other: <PlugIcon size={20} />,
};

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
      {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
      {copied ? "Copied" : label}
    </button>
  );
}

export default function McpConnect({ guides }: { guides: ClientGuide[] }) {
  const [active, setActive] = useState(guides[0]?.id);
  const guide = guides.find((g) => g.id === active) ?? guides[0];

  return (
    <section className="mcp-connect">
      <div className="mcp-tiles" role="tablist" aria-label="Client">
        {guides.map((g) => (
          <button
            key={g.id}
            type="button"
            role="tab"
            aria-selected={g.id === guide.id}
            className={`mcp-tile${g.id === guide.id ? " on" : ""}`}
            onClick={() => setActive(g.id)}
          >
            <span className="mcp-tile-ic">{CLIENT_ICON[g.id]}</span>
            <span className="mcp-tile-n">{g.label}</span>
            <span className="mcp-tile-k">{g.kind}</span>
          </button>
        ))}
      </div>

      <div className="card mcp-panel" role="tabpanel">
        <ol className="mcp-steps">
          {guide.steps.map((s, i) => (
            <li key={i}>
              <span className="mcp-step-n">{i + 1}</span>
              <span><Step text={s} /></span>
            </li>
          ))}
        </ol>
        {(guide.install || guide.snippet) && (
          <div className="mcp-panel-r">
            {guide.install && <a className="btn btn-primary mcp-install" href={guide.install.href}>{CLIENT_ICON[guide.id]}{guide.install.label}</a>}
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
        )}
      </div>
    </section>
  );
}
