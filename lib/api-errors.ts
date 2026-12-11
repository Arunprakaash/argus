import { NextResponse } from "next/server";

// API answers that never show database or library internals to the caller:
// the real error goes to the server log, the response says what to do.

export const SERVER_ERROR_MESSAGE = "Something went wrong. Try again.";

/** Log `err` under `label` and answer 500 with a message safe to show. */
export function serverError(label: string, err: unknown, message = SERVER_ERROR_MESSAGE) {
  const detail = err instanceof Error ? err.message : (err as { message?: unknown } | null)?.message ?? err;
  console.error(`${label}:`, detail);
  return NextResponse.json({ error: message }, { status: 500 });
}

/** The request's JSON object; {} when the body is missing, not JSON, or not an object. */
export async function jsonBody(req: Request): Promise<Record<string, unknown>> {
  const body: unknown = await req.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}
