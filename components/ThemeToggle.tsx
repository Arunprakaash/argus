"use client";

import { useEffect, useState } from "react";
import { applyTheme, isTheme, THEME_KEY, type Theme } from "@/lib/theme";
import { MonitorIcon, MoonIcon, SunIcon } from "./icons";

const OPTIONS: { value: Theme; label: string; Icon: typeof SunIcon }[] = [
  { value: "system", label: "System", Icon: MonitorIcon },
  { value: "light", label: "Light", Icon: SunIcon },
  { value: "dark", label: "Dark", Icon: MoonIcon },
];

function stored(): Theme {
  try {
    const v = localStorage.getItem(THEME_KEY) ?? localStorage.getItem("theme");
    return isTheme(v) ? v : "system";
  } catch {
    return "system";
  }
}

/** System / Light / Dark segmented control. */
export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("system");
  useEffect(() => setTheme(stored()), []);

  // While following the system, follow its changes too.
  useEffect(() => {
    if (theme !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  function choose(next: Theme) {
    setTheme(next);
    try { localStorage.setItem(THEME_KEY, next); } catch { /* private mode: applies for this page only */ }
    applyTheme(next);
  }

  return (
    <div className="seg" role="radiogroup" aria-label="Theme">
      {OPTIONS.map(({ value, label, Icon }) => (
        <button key={value} type="button" role="radio" aria-checked={theme === value} title={label} aria-label={label}
          className={theme === value ? "on" : ""} onClick={() => choose(value)}>
          <Icon size={14} />
        </button>
      ))}
    </div>
  );
}
