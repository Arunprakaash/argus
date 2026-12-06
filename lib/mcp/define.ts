import type * as z from "zod/v4";
import type { McpServer, ToolAnnotations, CallToolResult, ToolCallback } from "@modelcontextprotocol/server";
import type { Principal } from "./auth";
import type { Permission } from "./permissions";
import { assertWithinRateLimit, recordCall } from "./audit";
import { ToolError } from "./errors";

// One shape for every tool. Tool modules hold only domain logic; scope checks,
// rate limiting, error mapping, result encoding and audit happen here once.

export type ResourceLink = { uri: string; name: string; description?: string; mimeType?: string };

export type ToolOutput<O> = {
  data: O;
  /** 1–3 lines for people; the JSON follows it in the text block. */
  summary: string;
  links?: ResourceLink[];
  /** Session the call was about, for the audit log. */
  sessionId?: string;
};

export type ToolDef<I extends z.ZodObject = z.ZodObject, O extends z.ZodObject = z.ZodObject> = {
  name: string;
  title: string;
  description: string;
  permission: Permission;
  annotations: ToolAnnotations;
  input: I;
  output: O;
  run: (args: z.output<I>, principal: Principal) => Promise<ToolOutput<z.output<O>>>;
};

/** A defined tool with its schema types sealed in, so tools of different shapes share one list. */
export type Tool = {
  name: string;
  title: string;
  description: string;
  permission: Permission;
  register: (server: McpServer, principal: Principal) => void;
};

export const defineTool = <I extends z.ZodObject, O extends z.ZodObject>(def: ToolDef<I, O>): Tool => ({
  name: def.name,
  title: def.title,
  description: def.description,
  permission: def.permission,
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

const failure = (text: string): CallToolResult => ({ content: [{ type: "text", text }], isError: true });

function registerTool<I extends z.ZodObject, O extends z.ZodObject>(server: McpServer, def: ToolDef<I, O>, principal: Principal): void {
  server.registerTool(
    def.name,
    {
      title: def.title,
      description: def.description,
      inputSchema: def.input,
      outputSchema: def.output,
      annotations: { title: def.title, ...def.annotations },
    },
    // The SDK types the callback with a conditional type over the schema, which
    // TypeScript can't resolve for a generic I; the shape is the same.
    (async (args: z.output<I>) => {
      const started = performance.now();
      let ok = false;
      const sid = (args as { session_id?: unknown }).session_id;
      let sessionId = typeof sid === "string" ? sid : undefined;
      try {
        await assertWithinRateLimit(principal);
        const out = await def.run(args, principal);
        ok = true;
        sessionId = out.sessionId ?? sessionId;
        return encode(out);
      } catch (e) {
        if (e instanceof ToolError) return failure(e.message);
        console.error(`mcp tool ${def.name}:`, e);
        return failure(INTERNAL_ERROR);
      } finally {
        recordCall({ principal, tool: def.name, sessionId, ok, ms: performance.now() - started });
      }
    }) as ToolCallback<I>,
  );
}
