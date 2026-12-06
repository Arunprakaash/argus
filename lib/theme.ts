// Light / dark / follow the system. Stored per browser; applied before first
// paint by the inline script in app/layout.tsx (no flash of the wrong theme).

export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_KEY = "argus_theme";

export const isTheme = (v: unknown): v is Theme => (THEMES as readonly unknown[]).includes(v);

/** Runs in <head> before paint. Keep it dependency-free. */
export const THEME_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)})||localStorage.getItem("theme")||"system";var d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);var e=document.documentElement;if(d)e.setAttribute("data-theme","dark");e.style.colorScheme=d?"dark":"light"}catch(_){}})()`;

export function applyTheme(theme: Theme) {
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  const el = document.documentElement;
  if (dark) el.setAttribute("data-theme", "dark");
  else el.removeAttribute("data-theme");
  el.style.colorScheme = dark ? "dark" : "light";
}
