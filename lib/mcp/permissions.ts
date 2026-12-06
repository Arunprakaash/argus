// What a caller may do over MCP. OAuth users get permissions from their Argus
// role (public.profiles.role); API keys carry their own list (api_keys.scopes).

export const PERMISSIONS = {
  sessionsRead: "sessions:read",
  transcriptsRead: "transcripts:read",
  notesWrite: "notes:write",
  analysisRun: "analysis:run",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];
export const ALL_PERMISSIONS = Object.values(PERMISSIONS) as Permission[];

/** Shown on the consent screen and the MCP page. */
export const PERMISSION_INFO: Record<Permission, string> = {
  "sessions:read": "See interview sessions, outcomes, flags, analysis verdicts and response-time stats",
  "transcripts:read": "Read candidate and agent transcripts",
  "notes:write": "Add QA notes to sessions",
  "analysis:run": "Re-run session analysis",
};

/** One-word names for chips and group headings. */
export const PERMISSION_TITLE: Record<Permission, string> = {
  "sessions:read": "Sessions",
  "transcripts:read": "Transcripts",
  "notes:write": "Notes",
  "analysis:run": "Re-run analysis",
};

/** Roles as stored in public.profiles.role (see 0003_auth_profiles.sql). */
export const ROLE_PERMISSIONS: Record<string, Permission[]> = {
  reviewer: [PERMISSIONS.sessionsRead, PERMISSIONS.transcriptsRead, PERMISSIONS.notesWrite],
  admin: ALL_PERMISSIONS,
};

export const permissionsForRole = (role: string | null): Permission[] => (role ? ROLE_PERMISSIONS[role] ?? [] : []);

export const isPermission = (s: string): s is Permission => (ALL_PERMISSIONS as string[]).includes(s);

/** Every MCP call needs at least this; it's the "is a member" check. */
export const BASE_PERMISSION: Permission = PERMISSIONS.sessionsRead;
