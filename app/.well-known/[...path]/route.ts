import { serveWellKnown } from "@/lib/mcp/http";

export const runtime = "nodejs";

export { serveWellKnown as GET, serveWellKnown as OPTIONS };
