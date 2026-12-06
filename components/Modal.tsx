"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { XIcon } from "./icons";

// Two modal layouts, one behaviour (Escape and backdrop close, focus returns
// to whatever opened it):
//   Dialog: centred. Short, focused tasks: create something, connect something.
//   Sheet:  right-hand panel. Editing one item of a list that stays in view.

type ModalProps = {
  onClose: () => void;
  title: string;
  icon?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
};

function Modal({ kind, onClose, title, icon, children, footer }: ModalProps & { kind: "dialog" | "sheet" }) {
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    opener.current = document.activeElement;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (opener.current instanceof HTMLElement) opener.current.focus();
    };
  }, [onClose]);

  return createPortal(
    <div className={`modal-overlay ${kind}`} onMouseDown={onClose}>
      <section className={`modal ${kind}`} role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <header className="modal-h">
          {icon && <span className="modal-ic">{icon}</span>}
          <h2>{title}</h2>
          <button type="button" className="side-toggle" onClick={onClose} aria-label="Close"><XIcon size={16} /></button>
        </header>
        <div className="modal-b">{children}</div>
        {footer && <footer className="modal-f">{footer}</footer>}
      </section>
    </div>,
    document.body,
  );
}

export const Dialog = (props: ModalProps) => <Modal kind="dialog" {...props} />;
export const Sheet = (props: ModalProps) => <Modal kind="sheet" {...props} />;
