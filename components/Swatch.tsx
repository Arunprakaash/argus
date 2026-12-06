"use client";

import { useEffect, useRef, useState } from "react";

/** A colour token rendered as a swatch, with the value the browser resolved for it. */
export default function Swatch({ token, kind = "fill" }: { token: string; kind?: "fill" | "text" | "line" }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [value, setValue] = useState("");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const css = getComputedStyle(el);
    setValue(toHex(kind === "text" ? css.color : kind === "line" ? css.borderTopColor : css.backgroundColor));
  }, [kind]);

  const v = `var(--${token})`;
  const style =
    kind === "text" ? { color: v } : kind === "line" ? { borderColor: v, borderWidth: 2 } : { background: v };
  return (
    <span className="ds-sw-wrap">
      <span ref={ref} className={`ds-sw ds-sw-${kind}`} style={style}>{kind === "text" ? "Aa" : null}</span>
      <code className="ds-val">{value}</code>
    </span>
  );
}

/** "rgb(1, 2, 3)", "rgba(…)" or "color(srgb r g b / a)" → "#010203" (or "#01020380" with alpha). */
function toHex(c: string): string {
  const srgb = c.match(/color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)/);
  const rgb = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  const parts = srgb
    ? [...srgb.slice(1, 4).map((x) => Number(x) * 255), srgb[4] === undefined ? 1 : Number(srgb[4])]
    : rgb
      ? [...rgb.slice(1, 4).map(Number), rgb[4] === undefined ? 1 : Number(rgb[4])]
      : null;
  if (!parts) return c;
  const [r, g, b, a] = parts;
  const h = (n: number) => Math.round(n).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}${a < 1 ? h(a * 255) : ""}`;
}
