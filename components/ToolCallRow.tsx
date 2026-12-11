"use client";
import { useState } from "react";
import type { ToolItem } from "@/lib/transcript-timeline";
import { useToolLabel } from "./agent-profile-context";
import { CallTime } from "./TranscriptTurn";

const asText = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v, null, 2));

/** A tool the agent called, between transcript turns; opens to show its arguments and output. */
export default function ToolCallRow({ item, startMs, active = false }: { item: ToolItem; startMs: number; active?: boolean }) {
  const [open, setOpen] = useState(false);
  const label = useToolLabel();
  return (
    <div className={`tool-row${active ? " active" : ""}${open ? " open" : ""}`}>
      <button type="button" className="tool-row-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="tool-row-kind">Tool call</span>
        <span className="tool-row-name">{label(item.name)}</span>
        <CallTime iso={item.ts} startMs={startMs} />
        <span className="tool-row-caret" aria-hidden>{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div className="tool-row-body">
          {item.args != null && (
            <div>
              <div className="tool-row-k">Arguments</div>
              <pre className="tool-row-v">{asText(item.args)}</pre>
            </div>
          )}
          {item.output != null && (
            <div>
              <div className="tool-row-k">Output</div>
              <pre className="tool-row-v">{asText(item.output)}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
