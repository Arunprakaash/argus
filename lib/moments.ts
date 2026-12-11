// A moment in a session: seconds from the call's start, carried in the
// session URL as ?t=<seconds>. Opening the link plays the replay from there
// (or, without a recording, scrolls the transcript to the turn at that time).

export const MOMENT_PARAM = "t";

/** ?t= value → seconds, or null when absent or not a time. */
export function parseMoment(value: string | null | undefined): number | null {
  if (value == null || value.trim() === "") return null;
  const sec = Number(value);
  return Number.isFinite(sec) && sec >= 0 ? sec : null;
}

/** `path` with the moment added to its query (keeps whatever query it has). */
export function withMoment(path: string, sec: number): string {
  const [base, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  params.set(MOMENT_PARAM, String(Math.floor(sec)));
  return `${base}?${params}`;
}
