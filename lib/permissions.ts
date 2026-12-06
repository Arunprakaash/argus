// Who may do what. Single source for the dashboard, API routes and MCP.
//
// Two levels (see supabase/migrations/0020_orgs_workspaces.sql):
//   org role        owner | admin | member   — people, workspaces, the org itself
//   workspace role  admin | reviewer | viewer — the data and settings of one workspace
// Org owners and admins are admins of every workspace in their org.

// ── Workspace permissions ───────────────────────────────────────────────────
export const PERMISSIONS = {
  sessionsRead: "sessions:read",
  transcriptsRead: "transcripts:read",
  notesWrite: "notes:write",
  analysisRun: "analysis:run",
  /** Integrations, alerts, LiveKit, semantic search, API keys. */
  workspaceManage: "workspace:manage",
  /** API keys only: send interview events into the workspace. */
  ingestWrite: "ingest:write",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];
export const ALL_PERMISSIONS = Object.values(PERMISSIONS) as Permission[];
export const isPermission = (s: string): s is Permission => (ALL_PERMISSIONS as string[]).includes(s);

/** Every workspace call needs at least this; it's the "can see this workspace" check. */
export const BASE_PERMISSION: Permission = PERMISSIONS.sessionsRead;

export const WORKSPACE_ROLES = ["admin", "reviewer", "viewer"] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];
export const isWorkspaceRole = (s: unknown): s is WorkspaceRole => (WORKSPACE_ROLES as readonly unknown[]).includes(s);

const VIEWER: Permission[] = [PERMISSIONS.sessionsRead, PERMISSIONS.transcriptsRead];
const REVIEWER: Permission[] = [...VIEWER, PERMISSIONS.notesWrite];
const WS_ADMIN: Permission[] = [...REVIEWER, PERMISSIONS.analysisRun, PERMISSIONS.workspaceManage];

export const WORKSPACE_ROLE_PERMISSIONS: Record<WorkspaceRole, Permission[]> = {
  viewer: VIEWER,
  reviewer: REVIEWER,
  admin: WS_ADMIN,
};

export const permissionsForWorkspaceRole = (role: WorkspaceRole | null): Permission[] =>
  role ? WORKSPACE_ROLE_PERMISSIONS[role] : [];

// ── Org permissions ─────────────────────────────────────────────────────────
export const ORG_PERMISSIONS = {
  /** Invite and remove people, change roles and workspace access. */
  members: "org:members",
  /** Create, rename and delete workspaces. */
  workspaces: "org:workspaces",
  /** Rename the org, change its URL. */
  manage: "org:manage",
  /** Make or remove owners, delete the org. */
  owners: "org:owners",
} as const;

export type OrgPermission = (typeof ORG_PERMISSIONS)[keyof typeof ORG_PERMISSIONS];

export const ORG_ROLES = ["owner", "admin", "member"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];
export const isOrgRole = (s: unknown): s is OrgRole => (ORG_ROLES as readonly unknown[]).includes(s);

const ORG_ADMIN: OrgPermission[] = [ORG_PERMISSIONS.members, ORG_PERMISSIONS.workspaces, ORG_PERMISSIONS.manage];

export const ORG_ROLE_PERMISSIONS: Record<OrgRole, OrgPermission[]> = {
  member: [],
  admin: ORG_ADMIN,
  owner: [...ORG_ADMIN, ORG_PERMISSIONS.owners],
};

/** The role someone has in a workspace given their org role and workspace grant. */
export function effectiveWorkspaceRole(orgRole: OrgRole, granted: WorkspaceRole | null): WorkspaceRole | null {
  return orgRole === "owner" || orgRole === "admin" ? "admin" : granted;
}

// ── Display ─────────────────────────────────────────────────────────────────
export const ROLE_INFO: Record<OrgRole | WorkspaceRole, { title: string; info: string }> = {
  owner: { title: "Owner", info: "Everything, including owners and deleting the organization" },
  admin: { title: "Admin", info: "Manages people and settings" },
  member: { title: "Member", info: "Sees only the workspaces they're added to" },
  reviewer: { title: "Reviewer", info: "Reads sessions and writes notes" },
  viewer: { title: "Viewer", info: "Read-only" },
};

/** Workspace admin, as distinct from org admin, in the workspace role picker. */
export const WORKSPACE_ROLE_INFO: Record<WorkspaceRole, { title: string; info: string }> = {
  admin: { title: "Admin", info: "Integrations, alerts, API keys, re-running analysis" },
  reviewer: ROLE_INFO.reviewer,
  viewer: ROLE_INFO.viewer,
};

/** Shown on the consent screen and the MCP page. */
export const PERMISSION_INFO: Record<Permission, string> = {
  "sessions:read": "Outcomes, flags, verdicts and response times",
  "transcripts:read": "What candidates and the agent said",
  "notes:write": "Add QA notes to sessions",
  "analysis:run": "Run a session's analysis again",
  "workspace:manage": "Integrations, alerts and API keys",
  "ingest:write": "Send interview events",
};

/** One-word names for chips and group headings. */
export const PERMISSION_TITLE: Record<Permission, string> = {
  "sessions:read": "Sessions",
  "transcripts:read": "Transcripts",
  "notes:write": "Notes",
  "analysis:run": "Re-run analysis",
  "workspace:manage": "Settings",
  "ingest:write": "Ingest",
};

/** Permissions an MCP client can use (settings and ingest stay in the dashboard / agent). */
export const MCP_PERMISSIONS: Permission[] = [
  PERMISSIONS.sessionsRead,
  PERMISSIONS.transcriptsRead,
  PERMISSIONS.notesWrite,
  PERMISSIONS.analysisRun,
];

/** What a new API key is for; each maps to a fixed set of scopes. */
export const API_KEY_PRESETS = {
  read: {
    title: "Read sessions",
    info: "Scripts, BI and MCP clients: sessions, transcripts, flags and stats.",
    scopes: [PERMISSIONS.sessionsRead, PERMISSIONS.transcriptsRead] as Permission[],
  },
  ingest: {
    title: "Agent ingest",
    info: "The interview agent's observer: sends events into this workspace.",
    scopes: [PERMISSIONS.ingestWrite] as Permission[],
  },
} as const;
export type ApiKeyPreset = keyof typeof API_KEY_PRESETS;
export const isApiKeyPreset = (s: unknown): s is ApiKeyPreset => typeof s === "string" && s in API_KEY_PRESETS;
