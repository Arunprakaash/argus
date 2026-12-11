"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** How long a copy button shows "Copied", ms. */
const COPIED_MS = 1500;

/** Copy text to the clipboard; `copied` stays true briefly so the button can confirm it. */
export function useCopy() {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = useCallback(async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  }, []);
  return { copied, copy };
}
