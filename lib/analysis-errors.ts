// What a failed analysis run means, in words for the status page. Stored errors
// are the raw exception text (provider responses with account ids, quotas and
// stack-ish detail); the page shows what happened and what to do instead.

/** Known failures, first match wins. */
const KNOWN: { match: RegExp; message: string }[] = [
  { match: /\b429\b|rate limit/i, message: "The AI provider's rate limit was reached. The job retries on its own; if this keeps happening, lower ANALYSIS_BATCH or raise the provider's limit." },
  { match: /\b401\b|\b403\b|api key/i, message: "The AI provider rejected the API key. Check LLM_API_KEY." },
  { match: /timed? ?out|timeout|ETIMEDOUT/i, message: "The AI provider didn't answer in time." },
  { match: /\b50[0-4]\b|overloaded|unavailable/i, message: "The AI provider had an outage." },
  { match: /no yes\/no answer/i, message: "The AI didn't give a clear yes/no for a question." },
  { match: /JSON|Unexpected token/i, message: "The AI's reply wasn't valid JSON." },
];

/** The first sentence, with masked secrets collapsed and account ids dropped. */
function firstSentence(raw: string): string {
  return raw
    .replace(/\*{4,}/g, "…")
    .replace(/\b(org|proj|acct|user)_[A-Za-z0-9]+/g, "…")
    .split(/(?<=\.)\s/)[0];
}

export function readableError(raw: string | null | undefined): string {
  const text = String(raw ?? "").trim();
  if (!text) return "Unknown error.";
  return KNOWN.find((k) => k.match.test(text))?.message ?? firstSentence(text);
}
