import * as z from "zod/v4";
import type { Permission } from "../permissions";
import { workspaceOfSession } from "../tenancy";
import type { McpWorkspace, Principal } from "./auth";
import { notFound, ToolError } from "./errors";

// Which workspace an MCP call acts in. Session tools take it from the session;
// the rest take an optional `workspace` argument, defaulting to the caller's
// only workspace.

export const WorkspaceRef = z
  .string()
  .trim()
  .max(90)
  .describe('Workspace as "org/workspace" (see list_workspaces). Optional when you can use only one.');

const usable = (p: Principal, perm: Permission) => p.workspaces.filter((w) => w.permissions.includes(perm));

export function workspaceByRef(p: Principal, perm: Permission, ref: string | undefined, tool: string): McpWorkspace {
  const options = usable(p, perm);
  if (ref) {
    const ws = options.find((w) => w.ref === ref || w.id === ref);
    if (!ws) throw new ToolError(`You have no workspace "${ref}" that allows ${tool}. Call list_workspaces to see yours.`);
    return ws;
  }
  if (options.length === 1) return options[0];
  if (!options.length) throw new ToolError(`None of your workspaces allow ${tool}.`);
  throw new ToolError(`You can use ${options.length} workspaces. Pass workspace as one of: ${options.map((w) => w.ref).join(", ")}.`);
}

/** The workspace of a session the caller may read with `perm`; unknown and forbidden look the same. */
export async function workspaceBySession(p: Principal, perm: Permission, sessionId: string): Promise<McpWorkspace> {
  const id = await workspaceOfSession(sessionId);
  const ws = id ? usable(p, perm).find((w) => w.id === id) : undefined;
  if (!ws) throw notFound("session", sessionId, "search_sessions");
  return ws;
}
