import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { RESOURCE_MIME_TYPE, RESOURCE_URI_META_KEY } from "@modelcontextprotocol/ext-apps/server";
import { buildServer } from "../server";
import type { Principal } from "../auth";
import { PERMISSIONS, type Permission } from "../../permissions";
import { MODEL_TOOLS } from "../tools";
import { SESSION_PLAYER_URI } from "./uris";

// What a host sees of the session player over MCP: listing and reading only,
// so no database is involved.

const principal = (permissions: Permission[]): Principal => ({ kind: "user", id: "u1", label: "Test", workspaces: [], permissions });

async function connect(p: Principal) {
  const server = await buildServer({ era: "modern", authInfo: { token: "t", clientId: "c", scopes: [], extra: { principal: p } } });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-host", version: "1.0.0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

describe("session player app", () => {
  beforeEach(() => vi.stubEnv("SUPABASE_URL", "https://proj.supabase.co"));
  afterEach(() => vi.unstubAllEnvs());

  it("get_session points at the player; the media tool is for the player only", async () => {
    const client = await connect(principal([PERMISSIONS.sessionsRead, PERMISSIONS.transcriptsRead]));
    const { tools } = await client.listTools();
    const getSession = tools.find((t) => t.name === "get_session");
    expect(getSession?._meta).toEqual({ ui: { resourceUri: SESSION_PLAYER_URI }, [RESOURCE_URI_META_KEY]: SESSION_PLAYER_URI });
    expect(tools.find((t) => t.name === "get_session_media")?._meta).toEqual({ ui: { visibility: ["app"] } });
    expect(tools.find((t) => t.name === "get_transcript")?._meta).toBeUndefined();
    expect(MODEL_TOOLS.map((t) => t.name)).not.toContain("get_session_media"); // not shown as callable on the MCP settings page
  });

  it("serves one self-contained page that may load only the recording origins", async () => {
    const client = await connect(principal([PERMISSIONS.sessionsRead]));
    const { contents } = await client.readResource({ uri: SESSION_PLAYER_URI });
    expect(contents).toHaveLength(1);
    const [page] = contents;
    expect(page.mimeType).toBe(RESOURCE_MIME_TYPE);
    expect(page._meta).toEqual({ ui: { csp: { resourceDomains: ["https://proj.supabase.co", "https://*.amazonaws.com"] }, prefersBorder: true } });
    const html = "text" in page ? page.text : "";
    expect(html).toMatch(/^<!doctype html>/);
    expect(html.match(/<\/script/gi)).toHaveLength(1); // the inline bundle can't close its own tag early
    expect(html).not.toMatch(/<script[^>]+src=/); // nothing fetched from elsewhere
  });

  it("isn't offered to callers who can't read sessions", async () => {
    const client = await connect(principal([]));
    const { resources } = await client.listResources();
    expect(resources.some((r) => r.uri === SESSION_PLAYER_URI)).toBe(false);
  });
});
