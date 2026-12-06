// Small presentation helpers shared across dashboard pages.

export function statusBadgeClass(status: string): string {
  switch (status) {
    case "completed":
      return "green";
    case "active":
      return "blue";
    case "abandoned":
      return "amber";
    case "error":
      return "red";
    default:
      return "gray";
  }
}

export function severityClass(sev?: string): string {
  switch ((sev || "").toLowerCase()) {
    case "high":
      return "red";
    case "medium":
      return "amber";
    case "low":
      return "gray";
    default:
      return "gray";
  }
}

export function fmtDuration(sec?: number | null): string {
  if (!sec && sec !== 0) return "—";
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function fmtTimecode(sec?: number | null): string {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function fmtDate(iso?: string | null, timeZone?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function titleCase(s?: string | null): string {
  if (!s) return "—";
  return s.replace(/[_-]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Candidate name for display: ALL-CAPS names become Title Case; missing → null. */
export function displayName(n?: string | null): string | null {
  if (!n) return null;
  return n === n.toUpperCase() ? n.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : n;
}

/** "just now", "5 min ago", "3 h ago", "2 d ago"; older than a month falls back to the date. */
export function fmtAgo(iso?: string | null, now = Date.now()): string {
  if (!iso) return "never";
  const sec = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (sec < 60) return "just now";
  if (sec < 3600) return `${Math.floor(sec / 60)} min ago`;
  if (sec < 86_400) return `${Math.floor(sec / 3600)} h ago`;
  if (sec < 30 * 86_400) return `${Math.floor(sec / 86_400)} d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
