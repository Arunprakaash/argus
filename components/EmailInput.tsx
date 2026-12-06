"use client";

import { useRef } from "react";
import { XIcon } from "./icons";
import { isEmail, splitEmails } from "@/lib/email";

/**
 * Email addresses as chips. Enter, comma, space, semicolon or Tab turns the
 * typed text into a chip; pasting a list adds them all; Backspace on an empty
 * field removes the last one. Enter with nothing typed calls onSubmit.
 *
 * The unfinished text (`draft`) is controlled by the parent so a submit can
 * include it: committing it on blur would reflow the form under the pointer.
 */
export default function EmailInput({ value, onChange, draft, onDraftChange, onSubmit, max, autoFocus, label }: {
  value: string[];
  onChange: (emails: string[]) => void;
  draft: string;
  onDraftChange: (text: string) => void;
  onSubmit?: () => void;
  max: number;
  autoFocus?: boolean;
  label: string;
}) {
  const setDraft = onDraftChange;
  const input = useRef<HTMLInputElement>(null);

  /** Adds every address in `text`; `rest` stays in the field as the address still being typed. */
  function add(text: string, rest = "") {
    const next = [...value];
    for (const e of splitEmails(text)) if (!next.includes(e) && next.length < max) next.push(e);
    if (next.length !== value.length) onChange(next);
    setDraft(rest);
  }

  /** Whatever follows the last separator is unfinished; everything before it becomes chips. */
  function take(text: string) {
    const cut = text.search(/[^\s,;]*$/);
    if (cut === 0) return setDraft(text);
    add(text.slice(0, cut), text.slice(cut));
  }
  const remove = (email: string) => onChange(value.filter((e) => e !== email));

  return (
    <div className="chips" onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); input.current?.focus(); } }}>
      {value.map((email) => {
        const ok = isEmail(email);
        return (
          <span key={email} className={`chip${ok ? "" : " bad"}`} title={ok ? email : "Not a valid email"}>
            <span>{email}</span>
            <button type="button" aria-label={`Remove ${email}`} onClick={() => remove(email)}><XIcon size={12} /></button>
          </span>
        );
      })}
      <input
        ref={input}
        type="email"
        multiple
        aria-label={label}
        autoFocus={autoFocus}
        placeholder={value.length ? "" : "name@company.com, another@company.com"}
        value={draft}
        onChange={(e) => take(e.target.value)}
        onPaste={(e) => { e.preventDefault(); add(draft + e.clipboardData.getData("text")); }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") {
            e.preventDefault();
            if (draft.trim()) add(draft); else onSubmit?.();
          } else if (e.key === "Tab" && draft.trim()) {
            e.preventDefault();
            add(draft);
          } else if (e.key === "Backspace" && !draft && value.length) {
            onChange(value.slice(0, -1));
          }
        }}
      />
    </div>
  );
}
