"use client";

import { useEffect, useRef, useState } from "react";

/** Open state for a menu that closes on outside click, Escape and resize. */
export function usePopover<T extends HTMLElement = HTMLDivElement>() {
  const [open, setOpen] = useState(false);
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onResize = () => setOpen(false); // a measured position would go stale
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);
  return { open, setOpen, toggle: () => setOpen((o) => !o), close: () => setOpen(false), ref };
}

/**
 * Where a sidebar menu opens: just right of the sidebar, bottom-aligned with
 * its button. Use with position: fixed (the sidebar scrolls and would clip it).
 */
export function besideSidebar(button: HTMLElement): { left: number; bottom: number } {
  const r = button.getBoundingClientRect();
  const edge = button.closest("aside")?.getBoundingClientRect().right ?? r.right;
  return { left: edge + 6, bottom: window.innerHeight - r.bottom };
}
