import type * as z from "zod/v4";
import type { McpServer, ToolAnnotations, CallToolResult, ToolCallback } from "@modelcontextprotocol/server";
import { RESOURCE_URI_META_KEY } from "@modelcontextprotocol/ext-apps/server";
import type { McpUiToolMeta } from "@modelcontextprotocol/ext-apps";
import type { McpWorkspace, Principal } from "./auth";
import type { Permission } from "../permissions";
import { assertWithinRateLimit, recordCall } from "./audit";
import { ToolError } from "./errors";
import { WorkspaceRef, workspaceByRef, workspaceBySession } from "./scope";

// One shape for every tool. Tool modules hold only domain logic; workspace
// resolution, permission checks, rate limiting, error mapping, result encoding
// and audit happen here once.
//
// Scope says where a call's workspace comes from:
//   "workspace"  an optional `workspace` argument (added to the input here)
//   "session"    the session named by `session_id`
//   "account"    none: the tool is about the caller (e.g. list_workspaces)

export type Scope = "workspace" | "session" | "account";
export type ToolContext<S extends Scope> = S extends "account"
  ? { principal: Principal }
  : { principal: Principal; ws: McpWorkspace };

export type ResourceLink = { uri: string; name: string; description?: string; mimeType?: string };

export type ToolOutput<O> = {
  data: O;
  /** 1–3 lines for people; the JSON follows it in the text block. */
  summary: string;
  links?: ResourceLink[];
  /** Session the call was about, for the audit log. */
  sessionId?: string;
};

export type ToolDef<I extends z.ZodObject = z.ZodObject, O extends z.ZodObject = z.ZodObject, S extends Scope = Scope> = {
  name: string;
  title: string;
  description: string;
  permission: Permission;
  scope: S;
  annotations: ToolAnnotations;
  input: I;
  output: O;
  /** MCP Apps: the view that shows this tool's result (`resourceUri`), and who may call it (`visibility`; ["app"] hides it from the model). */
  ui?: Pick<McpUiToolMeta, "resourceUri" | "visibility">;
  run: (args: z.output<I>, ctx: ToolContext<S>) => Promise<ToolOutput<z.output<O>>>;
};

/** A defined tool with its schema types sealed in, so tools of different shapes share one list. */
export type Tool = {
  name: string;
  title: string;
  description: string;
  permission: Permission;
  /** Only an MCP App view calls it; the model never sees it. */
  appOnly: boolean;
  register: (server: McpServer, principal: Principal) => void;
};

export const defineTool = <I extends z.ZodObject, O extends z.ZodObject, S extends Scope>(def: ToolDef<I, O, S>): Tool => ({
  name: def.name,
  title: def.title,
  description: def.description,
  permission: def.permission,
  appOnly: !!def.ui?.visibility && !def.ui.visibility.includes("model"),
  register: (server, principal) => registerTool(server, def, principal),
});

export const READ_ONLY: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const INTERNAL_ERROR = "Argus hit an internal error while running this tool. Try again; if it keeps failing, tell the Argus team.";

function encode<O>(out: ToolOutput<O>): CallToolResult {
  return {
    content: [
      { type: "text", text: `${out.summary}\n\n${JSON.stringify(out.data)}` },
      ...(out.links ?? []).map((l) => ({ type: "resource_link" as const, ...l })),
    ],
    structuredContent: out.data as Record<string, unknown>,
  };
}

/** Tool `_meta` for MCP Apps; the flat key is for hosts that predate `_meta.ui`. */
function uiMeta(ui: ToolDef["ui"]): Record<string, unknown> | undefined {
  if (!ui) return undefined;
  return { ui, ...(ui.resourceUri ? { [RESOURCE_URI_META_KEY]: ui.resourceUri } : {}) };
}

const failure = (text: string): CallToolResult => ({ content: [{ type: "text", text }], isError: true });

/** The call's context: its workspace, resolved from the arguments per the tool's scope. */
async function contextFor<S extends Scope>(def: ToolDef<z.ZodObject, z.ZodObject, S>, args: Record<string, unknown>, principal: Principal): Promise<ToolContext<S>> {
  if (def.scope === "account") return { principal } as ToolContext<S>;
  const ws =
    def.scope === "session"
      ? await workspaceBySession(principal, def.permission, String(args.session_id))
      : workspaceByRef(principal, def.permission, typeof args.workspace === "string" ? args.workspace : undefined, def.name);
  return { principal, ws } as ToolContext<S>;
}

function registerTool<I extends z.ZodObject, O extends z.ZodObject, S extends Scope>(server: McpServer, def: ToolDef<I, O, S>, principal: Principal): void {
  const inputSchema = def.scope === "workspace" ? def.input.extend({ workspace: WorkspaceRef.optional() }) : def.input;
  server.registerTool(
    def.name,
    {
      title: def.title,
      description: def.description,
      // The SDK's generic wants exactly I; the extended object is I plus `workspace`.
      inputSchema: inputSchema as I,
      outputSchema: def.output,
      annotations: { title: def.title, ...def.annotations },
      _meta: uiMeta(def.ui),
    },
    // The SDK types the callback with a conditional type over the schema, which
    // TypeScript can't resolve for a generic I; the shape is the same.
    (async (args: z.output<I>) => {
      const started = performance.now();
      let ok = false;
      const sid = (args as { session_id?: unknown }).session_id;
      let sessionId = typeof sid === "string" ? sid : undefined;
      let workspaceId: string | undefined;
      try {
        await assertWithinRateLimit(principal);
        const ctx = await contextFor(def as unknown as ToolDef<z.ZodObject, z.ZodObject, S>, args as Record<string, unknown>, principal);
        if ("ws" in ctx) workspaceId = ctx.ws.id;
        const out = await def.run(args, ctx);
        ok = true;
        sessionId = out.sessionId ?? sessionId;
        return encode(out);
      } catch (e) {
        if (e instanceof ToolError) return failure(e.message);
        console.error(`mcp tool ${def.name}:`, e);
        return failure(INTERNAL_ERROR);
      } finally {
        recordCall({ principal, tool: def.name, workspaceId, sessionId, ok, ms: performance.now() - started });
      }
    }) as ToolCallback<I>,
  );
}
