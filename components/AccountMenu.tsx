"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { displayName } from "@/lib/people";
import Avatar from "./Avatar";
import ThemeToggle from "./ThemeToggle";
import { ChevronsIcon, LogOutIcon } from "./icons";
import { usePopover } from "./use-popover";

export type AccountViewer = { email: string; name: string | null; avatarUrl: string | null };

/** The signed-in person at the bottom of the sidebar: theme and sign out. */
export default function AccountMenu({ viewer }: { viewer: AccountViewer }) {
  const router = useRouter();
  const { open, setOpen, ref } = usePopover();
  // Opens beside the sidebar, bottom-aligned with the button. Fixed, because
  // the sidebar scrolls and would clip it.
  const [pos, setPos] = useState({ left: 0, bottom: 0 });

  function toggle(e: React.MouseEvent<HTMLButtonElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const edge = e.currentTarget.closest("aside")?.getBoundingClientRect().right ?? r.right;
    setPos({ left: edge + 6, bottom: window.innerHeight - r.bottom });
    setOpen((o) => !o);
  }

  async function signOut() {
    await supabaseBrowser().auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <div ref={ref}>
      {open && (
        <div className="pop pop-side" role="menu" style={pos}>
          <div className="pop-row">
            Theme
            <ThemeToggle />
          </div>
          <div className="pop-sep" />
          <button type="button" role="menuitem" className="pop-item" onClick={signOut}>
            <LogOutIcon size={14} /> Sign out
          </button>
        </div>
      )}
      <button type="button" className="me-btn" onClick={toggle} aria-haspopup="menu" aria-expanded={open}>
        <Avatar name={viewer.name} email={viewer.email} url={viewer.avatarUrl} size="sm" />
        <span className="me-t">
          <b>{displayName(viewer)}</b>
          <small>{viewer.email}</small>
        </span>
        <ChevronsIcon size={14} />
      </button>
    </div>
  );
}
