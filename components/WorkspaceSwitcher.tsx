"use client";

import Link from "next/link";
import { CheckIcon, ChevronsIcon, GearIcon, PlusIcon } from "./icons";
import OrgLogo from "./OrgLogo";
import { usePopover } from "./use-popover";

export type SwitcherOrg = {
  slug: string;
  name: string;
  logoUrl: string | null;
  settings: string;
  workspaces: { slug: string; name: string; path: string }[];
};

/** Org / workspace picker at the top of the sidebar. */
export default function WorkspaceSwitcher({ orgs, current }: { orgs: SwitcherOrg[]; current: { org: string; workspace: string | null } }) {
  const { open, toggle, close, ref } = usePopover();
  const org = orgs.find((o) => o.slug === current.org);
  const ws = org?.workspaces.find((w) => w.slug === current.workspace);

  return (
    <div className="wsw" ref={ref}>
      <button type="button" className="wsw-btn" onClick={toggle} aria-haspopup="menu" aria-expanded={open}>
        <OrgLogo name={org?.name ?? "?"} url={org?.logoUrl ?? null} />
        <span className="wsw-t">
          <span className="wsw-org">{org?.name ?? "Argus"}</span>
          <span className="wsw-ws">{ws?.name ?? "Settings"}</span>
        </span>
        <ChevronsIcon size={14} />
      </button>
      {open && (
        <div className="pop" role="menu">
          {orgs.map((o, i) => (
            <div key={o.slug}>
              {i > 0 && <div className="pop-sep" />}
              <div className="pop-h">
                <span>{o.name}</span>
                <Link href={o.settings} className="pop-icon" onClick={close} aria-label={`${o.name} settings`} title="Settings">
                  <GearIcon size={13} />
                </Link>
              </div>
              {o.workspaces.map((w) => {
                const on = o.slug === current.org && w.slug === current.workspace;
                return (
                  <Link key={w.slug} href={w.path} role="menuitem" className={`pop-item${on ? " on" : ""}`} onClick={close}>
                    <span className="grow">{w.name}</span>
                    {on && <CheckIcon size={13} />}
                  </Link>
                );
              })}
            </div>
          ))}
          <div className="pop-sep" />
          <Link href="/new" role="menuitem" className="pop-item" onClick={close}>
            <PlusIcon size={13} /> New organization
          </Link>
        </div>
      )}
    </div>
  );
}
