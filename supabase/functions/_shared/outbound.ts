// Outbound requests to user-configured URLs (Slack incoming webhooks, generic
// alert webhooks). Shared by the app (Node) and the analyze Edge Function (Deno),
// so it stays runtime-neutral: each side passes its own DNS resolver.
//
// Guards against server-side request forgery: only https to a public address,
// no credentials in the URL, no redirects (a public host could bounce the
// request inward), and a deadline.

export const OUTBOUND_TIMEOUT_MS = 10_000;
/** How much of a failing response's body is shown back to the admin. */
export const OUTBOUND_ERROR_BODY_CHARS = 200;

/**
 * Every address a hostname resolves to (A and AAAA); throws when it doesn't resolve.
 * null means this runtime can't look hosts up, so only the URL itself is checked.
 */
export type Resolve = (hostname: string) => Promise<string[] | null>;

export type OutboundResult = { ok: true } | { ok: false; error: string };

function ipv4Octets(ip: string): number[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const octets = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  return octets.every((o) => o >= 0 && o <= 255) ? octets : null;
}

// Non-public IPv4 ranges as [first octets, prefix length].
const PRIVATE_V4: Array<[number[], number]> = [
  [[0], 8], // "this" network
  [[10], 8], // private
  [[100, 64], 10], // carrier-grade NAT
  [[127], 8], // loopback
  [[169, 254], 16], // link-local, cloud metadata
  [[172, 16], 12], // private
  [[192, 0, 0], 24], // IETF protocol assignments
  [[192, 168], 16], // private
  [[198, 18], 15], // benchmarking
  [[224], 4], // multicast
  [[240], 4], // reserved, broadcast
];

function inV4Range(octets: number[], [base, bits]: [number[], number]): boolean {
  const addr = ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
  const net = base.concat([0, 0, 0, 0]).slice(0, 4);
  const start = ((net[0] << 24) | (net[1] << 16) | (net[2] << 8) | net[3]) >>> 0;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (addr & mask) >>> 0 === (start & mask) >>> 0;
}

/** True when an IP literal is a public, routable address. Unknown formats are not public. */
export function isPublicAddress(ip: string): boolean {
  const v4 = ipv4Octets(ip);
  if (v4) return !PRIVATE_V4.some((r) => inV4Range(v4, r));

  const v6 = ip.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  if (!v6.includes(":")) return false;
  // IPv4-mapped / -compatible (::ffff:10.0.0.1): judge the embedded IPv4.
  const embedded = v6.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (embedded) return isPublicAddress(embedded[1]);
  if (v6 === "::" || v6 === "::1") return false;
  const first = parseInt(v6.split(":")[0] || "0", 16);
  if ((first & 0xfe00) === 0xfc00) return false; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return false; // fe80::/10 link-local
  if ((first & 0xff00) === 0xff00) return false; // ff00::/8 multicast
  return true;
}

function isIpLiteral(hostname: string): boolean {
  return ipv4Octets(hostname) !== null || hostname.startsWith("[") || hostname.includes(":");
}

/** Why this URL may not be called, or null when it may. Resolves the host to check where it points. */
export async function outboundUrlProblem(raw: string, resolve: Resolve): Promise<string | null> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "Enter a full URL, starting with https://.";
  }
  if (url.protocol !== "https:") return "The URL must start with https://.";
  if (url.username || url.password) return "The URL must not contain a username or password.";

  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) {
    return "The URL must point to a public address.";
  }
  let addresses: string[] | null;
  try {
    addresses = isIpLiteral(host) ? [host] : await resolve(host);
  } catch {
    return `Couldn't find ${host}.`;
  }
  if (addresses === null) return null;
  if (!addresses.length) return `Couldn't find ${host}.`;
  if (!addresses.every(isPublicAddress)) return "The URL must point to a public address.";
  return null;
}

/** POST a JSON body to a user-configured URL, after checking where it points. */
export async function postJsonOutbound(raw: string, body: unknown, resolve: Resolve): Promise<OutboundResult> {
  const problem = await outboundUrlProblem(raw, resolve);
  if (problem) return { ok: false, error: problem };
  let res: Response;
  try {
    res = await fetch(raw, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
    });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "TimeoutError";
    return { ok: false, error: timedOut ? "The URL didn't answer in time." : "Couldn't reach the URL." };
  }
  if (res.status >= 300 && res.status < 400) return { ok: false, error: `The URL redirected (${res.status}); use the final address.` };
  if (!res.ok) {
    const text = (await res.text().catch(() => "")).slice(0, OUTBOUND_ERROR_BODY_CHARS);
    return { ok: false, error: `Returned ${res.status}${text ? `: ${text}` : ""}` };
  }
  return { ok: true };
}
