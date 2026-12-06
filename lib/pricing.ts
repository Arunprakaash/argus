import { unstable_cache } from "next/cache";
import { env, intEnv } from "./env";

// Cost = LiveKit's real usage (session_usage_updated, stored per session) ×
// LiveKit's published price list. No price lives in this codebase: the list is
// fetched from LiveKit (the catalog behind livekit.com/pricing, served by their
// docs MCP server) and cached. A model with no published rate is reported as
// unpriced, never as $0.

/** One published rate: USD per `per` units for each plan id. */
type Rate = { metric: string; per: number; byPlan: Record<string, number> };

export type PriceCatalog = {
  plans: { id: string; name: string }[];
  models: Record<string, Rate[]>;
  fetchedAt: string;
};

/** A model's usage as LiveKit reports it (one entry of metrics.model_usage). */
export type UsageLine = {
  type: string;
  model: string;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  characters: number;
  audioSec: number;
};

export type PricedLine = UsageLine & {
  /** Catalog model the rates came from (differs when matched by name only). */
  pricedAs: string | null;
  costUsd: number | null;
};

export type CostSummary = {
  plan: { id: string; name: string } | null;
  totalUsd: number | null;
  lines: PricedLine[];
  /** Billable models with no published rate; left out of the total. */
  unpriced: string[];
  /** Why there's no total at all (catalog unreachable, no plan chosen). */
  problem: string | null;
};

const SOURCE_URL = () => env.livekitPricingUrl();
const REVALIDATE_SEC = intEnv("LIVEKIT_PRICING_REVALIDATE_SEC", 86_400);
const PROTOCOL_VERSION = "2025-06-18";
const SECONDS_PER: Record<string, number> = { second: 1, minute: 60, hour: 3600 };

/** "usd per 1,000,000 tokens" → 1e6 tokens; "usd per minute" → 60 seconds. */
function unitSize(unit: string): number | null {
  const m = /per\s+([\d,.]+)?\s*([a-z]+)/i.exec(unit);
  if (!m) return null;
  const count = m[1] ? Number(m[1].replace(/,/g, "")) : 1;
  const noun = m[2].toLowerCase().replace(/s$/, "");
  return count * (SECONDS_PER[noun] ?? 1);
}

/** Minimal MCP (JSON-RPC over streamable HTTP) call; handles JSON and SSE replies. */
async function rpc(method: string, params: unknown, session?: string) {
  const res = await fetch(SOURCE_URL(), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": PROTOCOL_VERSION,
      ...(session ? { "mcp-session-id": session } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: method, method, params }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`${method}: HTTP ${res.status}`);
  const text = await res.text();
  const payload = res.headers.get("content-type")?.includes("event-stream")
    ? text.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).pop() ?? ""
    : text;
  const msg = JSON.parse(payload);
  if (msg.error) throw new Error(`${method}: ${msg.error.message}`);
  return { result: msg.result, session: res.headers.get("mcp-session-id") ?? session };
}

async function fetchCatalog(): Promise<PriceCatalog> {
  const init = await rpc("initialize", {
    protocolVersion: PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: "argus", version: "1" },
  });
  const call = await rpc(
    "tools/call",
    { name: "get_pricing_info", arguments: { context: "Pricing an AI interview agent's per-session usage in its monitoring dashboard", format: "json" } },
    init.session ?? undefined,
  );
  const raw = JSON.parse(call.result.content[0].text);
  const plans: { id: string; name: string }[] = raw.plans.map((p: { id: string; name: string }) => ({ id: p.id, name: p.name }));

  const models: Record<string, Rate[]> = {};
  for (const group of Object.values(raw.inference) as { model_id: string; rates: Record<string, string>[] }[][]) {
    for (const m of group) {
      models[m.model_id] = m.rates.flatMap((r) => {
        const per = unitSize(r.unit);
        if (!per) return [];
        const byPlan = Object.fromEntries(
          plans.map((p) => [p.id, Number(r[p.id])]).filter(([, v]) => Number.isFinite(v)),
        );
        return [{ metric: r.metric, per, byPlan }];
      });
    }
  }
  if (!plans.length || !Object.keys(models).length) throw new Error("price list is empty");
  return { plans, models, fetchedAt: new Date().toISOString() };
}

const cachedCatalog = unstable_cache(fetchCatalog, ["livekit-price-catalog"], { revalidate: REVALIDATE_SEC });

/** LiveKit's price list, or null when it can't be fetched (costs then show as unavailable). */
export async function getPriceCatalog(): Promise<PriceCatalog | null> {
  try {
    return await cachedCatalog();
  } catch (e) {
    console.error("livekit price list:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Which usage quantity each published metric bills. */
const QUANTITY: Record<string, (u: UsageLine, hasCachedRate: boolean) => number> = {
  input_tokens: (u, hasCachedRate) => (hasCachedRate ? Math.max(0, u.inputTokens - u.cachedTokens) : u.inputTokens),
  cached_input_tokens: (u) => u.cachedTokens,
  output_tokens: (u) => u.outputTokens,
  minute_usage: (u) => u.audioSec,
  character_usage: (u) => u.characters,
};

const billable = (u: UsageLine) => u.inputTokens + u.outputTokens + u.characters + u.audioSec > 0;

/** Rates for a model: its LiveKit id, else the one catalog model with the same name (e.g. gpt-4o-mini → openai/gpt-4o-mini). */
function ratesFor(catalog: PriceCatalog, model: string): { id: string; rates: Rate[] } | null {
  if (catalog.models[model]) return { id: model, rates: catalog.models[model] };
  const byName = Object.keys(catalog.models).filter((id) => id.split("/").pop() === model);
  return byName.length === 1 ? { id: byName[0], rates: catalog.models[byName[0]] } : null;
}

function priceLine(u: UsageLine, catalog: PriceCatalog, plan: string): PricedLine {
  const match = ratesFor(catalog, u.model);
  if (!match) return { ...u, pricedAs: null, costUsd: null };
  const hasCachedRate = match.rates.some((r) => r.metric === "cached_input_tokens" && r.byPlan[plan] != null);
  let cost = 0;
  let billed = 0;
  for (const r of match.rates) {
    const qty = QUANTITY[r.metric]?.(u, hasCachedRate) ?? 0;
    if (!qty) continue;
    const price = r.byPlan[plan];
    if (price == null) return { ...u, pricedAs: match.id, costUsd: null };
    cost += (qty / r.per) * price;
    billed += qty;
  }
  return { ...u, pricedAs: match.id, costUsd: billed ? cost : null };
}

/** Prices usage lines with the catalog for `planId`. Non-billable lines (e.g. interruption checks) are dropped. */
export async function priceUsage(lines: UsageLine[], planId: string): Promise<CostSummary> {
  const billableLines = lines.filter(billable);
  const catalog = await getPriceCatalog();
  if (!catalog) return { plan: null, totalUsd: null, lines: billableLines.map((u) => ({ ...u, pricedAs: null, costUsd: null })), unpriced: [], problem: "LiveKit's price list is unavailable right now." };
  const plan = catalog.plans.find((p) => p.id === planId) ?? null;
  if (!plan) return { plan: null, totalUsd: null, lines: billableLines.map((u) => ({ ...u, pricedAs: null, costUsd: null })), unpriced: [], problem: "Choose your LiveKit plan in Integrations to see costs." };

  // Most expensive first; unpriced last.
  const priced = billableLines
    .map((u) => priceLine(u, catalog, plan.id))
    .sort((a, b) => (b.costUsd ?? -1) - (a.costUsd ?? -1));
  const known = priced.filter((l) => l.costUsd != null);
  return {
    plan,
    totalUsd: known.reduce((s, l) => s + l.costUsd!, 0),
    lines: priced,
    unpriced: priced.filter((l) => l.costUsd == null).map((l) => l.model),
    problem: null,
  };
}

const n = (v: unknown) => Number(v) || 0;

/** One entry of a session's metrics.model_usage (LiveKit's ModelUsage) as a UsageLine. */
export function usageFromLiveKit(u: Record<string, unknown>): UsageLine {
  return {
    type: String(u.type ?? ""),
    model: String(u.model ?? "unknown"),
    inputTokens: n(u.input_tokens),
    cachedTokens: n(u.input_cached_tokens),
    outputTokens: n(u.output_tokens),
    characters: n(u.characters_count),
    audioSec: n(u.audio_duration),
  };
}
