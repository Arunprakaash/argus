/** How a person is shown: their name, else the part of their email before the @. */
export function displayName(p: { name?: string | null; email?: string | null }): string {
  const name = p.name?.trim();
  if (name) return name;
  const local = p.email?.split("@")[0]?.trim();
  return local || "Someone";
}

/** One or two letters for an avatar placeholder. */
export function initials(p: { name?: string | null; email?: string | null }): string {
  const words = displayName(p).split(/[\s._-]+/).filter(Boolean);
  return ((words[0]?.[0] ?? "?") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
}
