// Org and workspace slugs appear in URLs: /{org}/{workspace}/sessions/…
// Format mirrors public.is_valid_slug (0020_orgs_workspaces.sql).

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

/** Top-level routes an org slug must not shadow, and org-level routes a workspace slug must not. */
export const RESERVED_ORG_SLUGS = new Set([
  "api", "auth", "login", "logout", "signup", "oauth", "invite", "invites", "new", "dashboard",
  "account", "settings", "admin", "help", "docs", "design", "static", "public", "well-known", "_next",
]);
export const RESERVED_WORKSPACE_SLUGS = new Set(["settings", "new", "members", "workspaces", "billing", "api"]);

/** "Sia Production!" → "sia-production" */
export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

/** Why a slug can't be used, or null when it can. */
export function slugProblem(slug: string, kind: "org" | "workspace"): string | null {
  if (!SLUG_RE.test(slug)) return "Use 1–40 lowercase letters, numbers and dashes, starting and ending with a letter or number.";
  const reserved = kind === "org" ? RESERVED_ORG_SLUGS : RESERVED_WORKSPACE_SLUGS;
  if (reserved.has(slug)) return `“${slug}” is reserved. Choose another.`;
  return null;
}

export const orgPath = (org: string, sub = "") => `/${org}${sub}`;

/** Every org member can open org settings (read-only without admin rights). */
export const orgSettingsPath = (orgSlug: string) => orgPath(orgSlug, "/settings");

/** Connecting AI apps over MCP: one connection covers all your workspaces, so it lives in settings. */
export const mcpSettingsPath = (orgSlug: string) => `${orgSettingsPath(orgSlug)}/mcp`;

/** Org settings pages that belong to one workspace at a time (with a workspace picker). */
export type WorkspaceSettingsSection = "integrations" | "agent";
/** A workspace's page in one of those sections; without a workspace, the picker's default. */
export const workspaceSettingsPath = (orgSlug: string, section: WorkspaceSettingsSection, wsSlug?: string) =>
  `${orgSettingsPath(orgSlug)}/${section}${wsSlug ? `/${wsSlug}` : ""}`;
/** Alerts, LiveKit, API keys. */
export const integrationsSettingsPath = (orgSlug: string, wsSlug?: string) => workspaceSettingsPath(orgSlug, "integrations", wsSlug);
/** How Argus reads the workspace's agent, and where its call videos live. */
export const agentSettingsPath = (orgSlug: string, wsSlug?: string) => workspaceSettingsPath(orgSlug, "agent", wsSlug);
export const workspacePath = (org: string, ws: string, sub = "") => `/${org}/${ws}${sub}`;
/** A workspace's test cases, or one of them. */
export const testCasesPath = (wsPath: string, id?: string) => `${wsPath}/test-cases${id ? `/${id}` : ""}`;
