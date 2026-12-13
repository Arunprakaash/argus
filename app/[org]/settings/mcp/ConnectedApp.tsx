"use client";

import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import { ClientLogo } from "@/components/client-logos";
import { ChevronDownIcon } from "@/components/icons";
import type { AppActivity } from "./activity";

/** One connected app: name, call count, its recent calls on demand, and `actions` (Revoke). */
export default function ConnectedApp({ name, connected, activity, actions }: {
  name: string;
  /** "Connected 3 days ago", shown when the app hasn't made a call yet. */
  connected: string;
  activity: AppActivity | undefined;
  actions: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const calls = activity?.recent ?? [];

  return (
    <div className="mcp-app">
      <div className="mcp-app-row">
        <span className="mcp-app-av" aria-hidden="true"><ClientLogo name={name} size={16} /></span>
        <div className="mcp-app-t">
          <div className="mcp-app-n">{name}</div>
          <div className="mcp-app-s">
            {activity ? `${activity.calls} call${activity.calls === 1 ? "" : "s"} · ${activity.lastAgo}` : connected}
          </div>
        </div>
        {calls.length > 0 && (
          <button type="button" className="btn mcp-app-more" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((o) => !o)}>
            Activity <ChevronDownIcon size={13} />
          </button>
        )}
        {actions}
      </div>
      {open && (
        <ol id={listId} className="mcp-calls">
          {calls.map((c) => (
            <li key={c.id} className="mcp-call" data-ok={c.ok}>
              <span className="mcp-call-tool" title={c.toolTitle}>{c.tool}</span>
              <span className="mcp-call-on">
                {c.session ? <Link href={c.session.href}>{c.session.label}</Link> : c.workspace}
              </span>
              <span className="mcp-call-meta" title={`${c.ms} ms`}>
                {!c.ok && <b>Failed · </b>}
                {c.ago}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
