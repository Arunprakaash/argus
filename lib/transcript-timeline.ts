// A session's transcript and tool calls on one clock: seconds from the call's
// start. Shared by the replay, the plain transcript, moment links (?t=) and
// notes pinned to a time, so all of them agree on which turn is "at" a time.
//
// A turn's ts is when it was added (the end of what was said), so an item is
// active from the previous item's ts until its own.

export type TurnRow = { id: string; role: string; text: string; ts: string; interrupted?: boolean };
export type ToolEventRow = {
  ts: string;
  payload?: { function_calls?: { name?: string; arguments?: unknown }[]; function_call_outputs?: unknown[] };
};

export type TurnItem = { _kind: "turn" } & TurnRow;
export type ToolItem = { _kind: "tool"; _idx: number; ts: string; name: string; args: unknown; output: unknown };
export type MergedItem = TurnItem | ToolItem;

export const itemKey = (item: MergedItem): string => (item._kind === "turn" ? item.id : `tool-${item._idx}`);

/** Turns and tool calls, oldest first. */
export function mergeTranscript(transcript: TurnRow[], toolEvents: ToolEventRow[]): MergedItem[] {
  const tools: ToolItem[] = [];
  let idx = 0;
  for (const ev of toolEvents) {
    const calls = ev.payload?.function_calls ?? [];
    const outputs = ev.payload?.function_call_outputs ?? [];
    calls.forEach((c, i) => {
      tools.push({ _kind: "tool", _idx: idx++, ts: ev.ts, name: c.name ?? "", args: c.arguments ?? null, output: outputs[i] ?? null });
    });
  }
  return [...transcript.map((t): TurnItem => ({ _kind: "turn", ...t })), ...tools]
    .sort((a, b) => new Date(a.ts).getTime() - new Date(b.ts).getTime());
}

/** The clock's zero: the call's start, or its first item when the start isn't known. */
export function anchorMs(startedAt: string | null, merged: MergedItem[]): number {
  if (startedAt) return new Date(startedAt).getTime();
  return merged.length ? new Date(merged[0].ts).getTime() : 0;
}

export const offsetSec = (ts: string, anchor: number): number => Math.max(0, (new Date(ts).getTime() - anchor) / 1000);

/** When item `index` becomes active: the previous item's end, or 0. */
export const itemStartSec = (merged: MergedItem[], index: number, anchor: number): number =>
  index <= 0 ? 0 : offsetSec(merged[index - 1].ts, anchor);

/** The item active at `sec`; after the last item, the last item. */
export function activeKeyAtTime(merged: MergedItem[], anchor: number, sec: number): string | null {
  for (let i = 0; i < merged.length; i++) {
    if (sec >= itemStartSec(merged, i, anchor) && sec < offsetSec(merged[i].ts, anchor)) return itemKey(merged[i]);
  }
  return merged.length ? itemKey(merged[merged.length - 1]) : null;
}
