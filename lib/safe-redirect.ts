/** A same-origin path to return to after sign-in, or the fallback. Blocks //host and absolute URLs. */
export function safeNextPath(next: string | null | undefined, fallback = "/dashboard"): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : fallback;
}
