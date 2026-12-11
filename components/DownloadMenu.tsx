"use client";

import { ChevronDownIcon, DownloadIcon } from "./icons";
import { usePopover } from "./use-popover";
import { EXPORT_FORMATS, exportHref, type ExportFormat } from "@/lib/export-formats";

const ORDER = Object.keys(EXPORT_FORMATS) as ExportFormat[];

/** The session's Download button: one menu entry per export format. */
export default function DownloadMenu({ sessionId }: { sessionId: string }) {
  const { open, toggle, close, ref } = usePopover();
  return (
    <div className="dl" ref={ref}>
      <button type="button" className="btn dl-btn" onClick={toggle} aria-haspopup="menu" aria-expanded={open}>
        <DownloadIcon size={13} /> Download <ChevronDownIcon size={13} />
      </button>
      {open && (
        <div className="pop dl-pop" role="menu">
          {ORDER.map((f) => (
            <a key={f} role="menuitem" className="pop-item dl-item" href={exportHref(sessionId, f)} download onClick={close}>
              <span>{EXPORT_FORMATS[f].label}<small>{EXPORT_FORMATS[f].hint}</small></span>
              <span className="dl-ext">.{f}</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
