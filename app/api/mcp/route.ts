import { serveMcp } from "@/lib/mcp/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// GET/DELETE get 405 from the SDK (no sessions in the 2026-07-28 transport).
export { serveMcp as GET, serveMcp as POST, serveMcp as DELETE };
