import { createHash } from "crypto";

// Alert format (Slack, email, webhook) is shared with the analyze Edge Function.
export * from "../supabase/functions/_shared/alert";

/** Send one email. `text` is always sent; `html` (lib/email-card.ts) when given. */
export async function sendResendEmail(to: string, subject: string, text: string, html?: string) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error("RESEND_API_KEY is not configured");
  const from = process.env.RESEND_FROM ?? "Argus <onboarding@resend.dev>";
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from, to: [to], subject, text, ...(html ? { html } : {}) }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Resend returned ${res.status}: ${body}`);
  }
}

export function hashApiKeyNode(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}
