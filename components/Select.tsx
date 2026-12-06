"use client";

import { useEffect, useRef, useState } from "react";
import { CheckIcon, ChevronDownIcon } from "./icons";
import { usePopover } from "./use-popover";

// The app's dropdown (not the browser's): a button that opens a themed list.
// The list is fixed-positioned so sheets and scrolling lists can't clip it,
// and it flips above the button when there's no room below.

export type SelectOption<T extends string> = { value: T; label: string };

const GAP = 4;
const MAX_LIST = 280;

export default function Select<T extends string>({ value, options, onChange, label, block, disabled }: {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  /** Accessible name (the visible text is the selected option). */
  label: string;
  /** Full width, form-field height (otherwise compact, for rows). */
  block?: boolean;
  disabled?: boolean;
}) {
  const { open, setOpen, ref } = usePopover();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<React.CSSProperties>({});
  const [active, setActive] = useState(0);
  const selected = options.find((o) => o.value === value);

  function show() {
    const r = button.current!.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    const up = below < Math.min(MAX_LIST, options.length * 34 + 8) && r.top > below;
    setStyle({
      left: r.left,
      minWidth: r.width,
      ...(up ? { bottom: window.innerHeight - r.top + GAP } : { top: r.bottom + GAP }),
    });
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  }

  function pick(i: number) {
    const o = options[i];
    setOpen(false);
    button.current?.focus();
    if (o && o.value !== value) onChange(o.value);
  }

  // A scroll elsewhere would leave the fixed list behind.
  useEffect(() => {
    if (!open) return;
    const onScroll = (e: Event) => { if (!list.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("scroll", onScroll, true);
    return () => window.removeEventListener("scroll", onScroll, true);
  }, [open, setOpen]);

  useEffect(() => {
    if (open) list.current?.querySelectorAll<HTMLElement>("[role=option]")[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); show(); }
      return;
    }
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(options.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === "Home") { e.preventDefault(); setActive(0); }
    else if (e.key === "End") { e.preventDefault(); setActive(options.length - 1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(active); }
    else if (e.key === "Tab") setOpen(false);
  }

  return (
    <div ref={ref} className={`sel-wrap${block ? " block" : ""}`}>
      <button
        ref={button}
        type="button"
        className={`sel${block ? " sel-block" : ""}`}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
      >
        <span className="sel-v">{selected?.label ?? ""}</span>
        <ChevronDownIcon size={14} />
      </button>
      {open && (
        <div ref={list} className="pop sel-list" role="listbox" aria-label={label} style={style}>
          {options.map((o, i) => (
            <div
              key={o.value}
              role="option"
              aria-selected={o.value === value}
              className={`pop-item${i === active ? " active" : ""}`}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()} // keep focus on the button
              onClick={() => pick(i)}
            >
              <span className="grow">{o.label}</span>
              {o.value === value && <CheckIcon size={14} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
