import * as z from "zod/v4";
import { defineTool, READ_ONLY } from "../define";
import { PERMISSIONS } from "../../permissions";

export default defineTool({
  name: "list_workspaces",
  title: "Your workspaces",
  description:
    "The Argus workspaces you can use, each one agent or environment with its own sessions. " +
    'Pass a workspace\'s ref (e.g. "acme/production") as the workspace argument of other tools when you have more than one.',
  permission: PERMISSIONS.sessionsRead,
  scope: "account",
  annotations: READ_ONLY,
  input: z.strictObject({}),
  output: z.object({
    workspaces: z.array(z.object({
      ref: z.string(),
      name: z.string(),
      organization: z.string(),
      permissions: z.array(z.string()),
    })),
  }),
  async run(_args, { principal }) {
    const workspaces = principal.workspaces.map((w) => ({ ref: w.ref, name: w.name, organization: w.org, permissions: w.permissions }));
    return {
      summary: workspaces.length === 1
        ? `One workspace: ${workspaces[0].ref}.`
        : `${workspaces.length} workspaces: ${workspaces.map((w) => w.ref).join(", ")}.`,
      data: { workspaces },
    };
  },
});
