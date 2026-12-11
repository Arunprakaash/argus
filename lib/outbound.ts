// Outbound requests to user-configured URLs from the app (Node). The checks are
// shared with the analyze Edge Function; this side resolves hosts with Node's DNS.
import { lookup } from "node:dns/promises";
import { postJsonOutbound, type OutboundResult } from "../supabase/functions/_shared/outbound";

export { outboundUrlProblem, isPublicAddress } from "../supabase/functions/_shared/outbound";

async function resolve(hostname: string): Promise<string[]> {
  return (await lookup(hostname, { all: true, verbatim: true })).map((a) => a.address);
}

/** POST JSON to a URL an admin configured (alert webhooks), refusing internal addresses. */
export function postJson(url: string, body: unknown): Promise<OutboundResult> {
  return postJsonOutbound(url, body, resolve);
}
