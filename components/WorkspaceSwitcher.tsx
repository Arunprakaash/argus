"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CheckIcon, ChevronsIcon, GearIcon, PlusIcon } from "./icons";

export type SwitcherOrg = {
  slug: string;
  name: string;
  /** Org settings link. */
  settings: string;
  workspaces: { slug: string; name: string; path: string }[];
};

/** Org / workspace picker at the top of the sidebar. */
export default function WorkspaceSwitcher({ orgs, current }: { orgs: SwitcherOrg[]; current: { org: string; workspace: string | null } }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const org = orgs.find((o) => o.slug === current.org);
  const ws = org?.workspaces.find((w) => w.slug === current.workspace);

  return (
    <div className="wsw" ref={ref}>
      <button type="button" className="wsw-btn" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        <span className="wsw-av" aria-hidden>{(org?.name ?? "?").slice(0, 1).toUpperCase()}</span>
        <span className="wsw-t">
          <span className="wsw-org">{org?.name ?? "Argus"}</span>
          <span className="wsw-ws">{ws?.name ?? "Settings"}</span>
        </span>
        <ChevronsIcon size={14} />
      </button>
      {open && (
        <div className="wsw-menu" role="menu">
          {orgs.map((o) => (
            <div key={o.slug} className="wsw-group">
              <div className="wsw-gh">
                <span>{o.name}</span>
                <Link href={o.settings} className="wsw-gear" onClick={() => setOpen(false)} aria-label={`${o.name} settings`} title="Organization settings">
                  <GearIcon size={13} />
                </Link>
              </div>
              {o.workspaces.length === 0 && <div className="wsw-none">No workspaces you can open.</div>}
              {o.workspaces.map((w) => {
                const on = o.slug === current.org && w.slug === current.workspace;
                return (
                  <Link key={w.slug} href={w.path} role="menuitem" className={`wsw-item${on ? " on" : ""}`} onClick={() => setOpen(false)}>
                    <span>{w.name}</span>
                    {on && <CheckIcon size={13} />}
                  </Link>
                );
              })}
            </div>
          ))}
          <Link href="/new" role="menuitem" className="wsw-item wsw-new" onClick={() => setOpen(false)}>
            <PlusIcon size={13} /> New organization
          </Link>
        </div>
      )}
    </div>
  );
}
