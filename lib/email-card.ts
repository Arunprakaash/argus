// One card layout for the emails Argus sends (mentions, invitations).
// Mail clients drop CSS variables and most <style> rules, so the colours are
// the light theme's resolved values from app/globals.css, inlined, and the
// layout is tables. No images: many clients block them by default.

const C = {
  page: "#f1f7f5", // ink-50
  card: "#ffffff", // ink-0
  border: "#dee8e5", // ink-150
  text: "#1a3940", // teal-800
  muted: "#536b70", // ink-600
  faint: "#8fa3a3", // ink-400
  quote: "#f1f7f5", // ink-50
  quoteEdge: "#b2c1bf", // ink-300
  avatar: "#e8f0ed", // ink-100
  primary: "#24555f", // teal-700
  onPrimary: "#ffffff", // ink-0
  accentInk: "#00675d", // mint-700
  accentTint: "#e4fbf5", // mint-50
};

const FONT = `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;

/** Escape text for HTML. */
export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** HTML that is already escaped (built with esc). */
export type Html = { html: string };

/** Escaped text with line breaks kept. */
export const lines = (s: string): Html => ({ html: esc(s).replace(/\r?\n/g, "<br>") });

/** "@Name" inside a quote; the recipient's own mention gets the highlight. */
export const mentionChip = (name: string, isRecipient: boolean): Html => ({
  html: `<span style="color:${C.accentInk};font-weight:600;${isRecipient ? `background:${C.accentTint};padding:0 2px;` : ""}">@${esc(name)}</span>`,
});

export type EmailCard = {
  /** Inbox preview line (hidden in the body). */
  preheader: string;
  /** Who did it: an initials disc beside the title. */
  actor?: { name: string; initials: string };
  /** Main line, plain text; parts in `strong` are bold. */
  title: string;
  strong?: string[];
  /** Small line under the title, e.g. "Aditya Shiroya · Sia". */
  context?: string;
  /** Quoted content (a note), shown as a block. */
  quote?: Html;
  /** A paragraph under the quote. */
  body?: string;
  cta: { label: string; url: string };
  /** Why they got this email. */
  footer: string;
};

/** Longest readable link text before it is cut with an ellipsis. */
const LINK_PREVIEW_MAX = 48;

/** A link as short readable text: host and path, no query, cut with "…". */
export function linkPreview(url: string): string {
  try {
    const u = new URL(url);
    const text = `${u.host}${u.pathname.replace(/\/+$/, "")}`;
    return text.length > LINK_PREVIEW_MAX ? `${text.slice(0, LINK_PREVIEW_MAX - 1)}…` : text;
  } catch {
    return url;
  }
}

function title(c: EmailCard): string {
  let html = esc(c.title);
  for (const s of c.strong ?? []) html = html.replace(esc(s), `<strong style="font-weight:600;">${esc(s)}</strong>`);
  return html;
}

export function renderEmailCard(c: EmailCard): string {
  const avatar = c.actor
    ? `<td width="40" valign="top" style="padding:0 12px 0 0;">
        <div style="width:36px;height:36px;line-height:36px;border-radius:50%;background:${C.avatar};color:${C.muted};font-size:13px;font-weight:600;text-align:center;">${esc(c.actor.initials)}</div>
      </td>`
    : "";
  const context = c.context
    ? `<div style="margin-top:2px;font-size:13px;line-height:20px;color:${C.muted};">${esc(c.context)}</div>`
    : "";
  const quote = c.quote
    ? `<tr><td style="padding:20px 0 0;">
        <div style="padding:12px 14px;background:${C.quote};border-left:3px solid ${C.quoteEdge};border-radius:4px;font-size:14px;line-height:22px;color:${C.text};">${c.quote.html}</div>
      </td></tr>`
    : "";
  const body = c.body
    ? `<tr><td style="padding:16px 0 0;font-size:14px;line-height:22px;color:${C.muted};">${lines(c.body).html}</td></tr>`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(c.preheader)}</title>
</head>
<body style="margin:0;padding:0;background:${C.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(c.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page};font-family:${FONT};">
  <tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
      <tr><td style="padding:0 4px 14px;font-size:15px;font-weight:700;letter-spacing:-0.01em;color:${C.text};">Argus</td></tr>
      <tr><td style="background:${C.card};border:1px solid ${C.border};border-radius:10px;padding:24px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr><td>
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              ${avatar}
              <td valign="middle" style="font-size:15px;line-height:22px;color:${C.text};">${title(c)}${context}</td>
            </tr></table>
          </td></tr>
          ${quote}
          ${body}
          <tr><td style="padding:22px 0 0;">
            <a href="${esc(c.cta.url)}" style="display:inline-block;padding:10px 18px;background:${C.primary};color:${C.onPrimary};border-radius:6px;font-size:14px;font-weight:600;text-decoration:none;">${esc(c.cta.label)}</a>
          </td></tr>
          <tr><td style="padding:16px 0 0;font-size:12px;line-height:18px;color:${C.faint};">
            Or open <a href="${esc(c.cta.url)}" style="color:${C.muted};">${esc(linkPreview(c.cta.url))}</a>
          </td></tr>
        </table>
      </td></tr>
      <tr><td style="padding:14px 4px 0;font-size:12px;line-height:18px;color:${C.faint};">${esc(c.footer)}</td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}
