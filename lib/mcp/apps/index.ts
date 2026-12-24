import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import type { McpUiResourceCsp } from "@modelcontextprotocol/ext-apps";
import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "../../env";
import { PERMISSIONS, type Permission } from "../../permissions";
import type { Principal } from "../auth";
import { mcpConfig } from "../config";
import sessionPlayerHtml from "./generated/session-player";
import { SESSION_PLAYER_URI } from "./uris";

// MCP Apps: views a host can show in the conversation for a tool's result.
// Each view is bundled into one HTML page by scripts/build-mcp-apps.mjs and
// served as a ui:// resource; a tool points at it with defineTool's `ui`.

type AppView = {
  name: string;
  uri: string;
  title: string;
  description: string;
  permission: Permission;
  html: string;
  /** Origins the sandboxed page may load from; anything else is blocked. */
  csp: () => McpUiResourceCsp;
};

const VIEWS: AppView[] = [
  {
    name: "session-player",
    uri: SESSION_PLAYER_URI,
    title: "Session player",
    description: "Plays a session's recording beside its transcript, with flags, notes and slow replies on the timeline.",
    permission: PERMISSIONS.sessionsRead,
    html: sessionPlayerHtml,
    csp: () => ({
      // Signed recording links: audio from Argus storage, interview video from
      // the workspace's own S3 bucket (bucket and region vary per workspace).
      resourceDomains: [new URL(env.supabaseUrl()).origin, "https://*.amazonaws.com"],
    }),
  },
];

export function registerApps(server: McpServer, principal: Principal): void {
  for (const view of VIEWS) {
    if (!principal.permissions.includes(view.permission)) continue;
    const meta = { ui: { csp: view.csp(), prefersBorder: true } };
    server.registerResource(
      view.name,
      view.uri,
      {
        title: view.title,
        description: view.description,
        mimeType: RESOURCE_MIME_TYPE,
        _meta: meta,
        cacheHint: { ttlMs: mcpConfig.cache.listsMs, cacheScope: "public" },
      },
      async (uri) => ({ contents: [{ uri: uri.href, mimeType: RESOURCE_MIME_TYPE, text: view.html, _meta: meta }] }),
    );
  }
}
