// Display helpers for usage and cost. Prices come from lib/pricing.ts.

export function fmtUsd(n: number): string {
  if (n < 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(2)}`;
}

export function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

/** Display names for LiveKit's ModelUsage types. */
export const USAGE_TYPE_LABEL: Record<string, string> = {
  llm_usage: "LLM",
  tts_usage: "Text-to-Speech",
  stt_usage: "Speech-to-Text",
  interruption_usage: "Interruptions",
};
