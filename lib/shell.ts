import { cookies } from "next/headers";
import { getRequestTimeZone } from "./tz-server";
import { agentSettingsPath, integrationsSettingsPath, mcpSettingsPath, orgSettingsPath, testCasesPath } from "./slug";
export { orgSettingsPath };
import { LAST_WORKSPACE_COOKIE } from "./shell-cookies";
export { LAST_WORKSPACE_COOKIE };
import type { Access } from "./tenancy";
import type { Nav } from "@/components/AppShell";
import type { Crumbs } from "@/components/Breadcrumbs";
import type { SwitcherOrg } from "@/components/WorkspaceSwitcher";

// Server-side inputs every app-shell layout needs.


export function switcherFor(access: Access): SwitcherOrg[] {
  return access.orgs.map((o) => ({
    slug: o.slug,
    name: o.name,
    logoUrl: o.logoUrl,
    settings: orgSettingsPath(o.slug),
    workspaces: access.workspaces
      .filter((w) => w.org.id === o.id)
      .map((w) => ({ slug: w.slug, name: w.name, path: w.path })),
  }));
}

export function workspaceCrumbs(base: string): Crumbs {
  return {
    base,
    home: "Sessions",
    sections: [
      { prefix: "/analytics", label: "Analytics" },
      { prefix: "/functions", label: "Functions" },
      { prefix: "/test-cases", label: "Test cases" },
    ],
    detail: { pattern: "/sessions/[^/]+", parent: "Sessions" },
  };
}

export function orgCrumbs(base: string): Crumbs {
  return {
    base,
    home: "General",
    sections: [
      { prefix: "/members", label: "Members" },
      { prefix: "/workspaces", label: "Workspaces" },
      { prefix: "/agent", label: "Agent" },
      { prefix: "/integrations", label: "Integrations" },
      { prefix: "/mcp", label: "MCP" },
    ],
  };
}

export async function shellPrefs(): Promise<{ tz: string; collapsed: boolean }> {
  const [tz, jar] = await Promise.all([getRequestTimeZone(), cookies()]);
  return { tz, collapsed: jar.get("argus_sidebar")?.value === "collapsed" };
}

export function workspaceNav(base: string, orgSettings: string): Nav {
  return {
    items: [
      { href: base, label: "Sessions", icon: "sessions", exact: true, also: [`${base}/sessions/`] },
      { href: `${base}/analytics`, label: "Analytics", icon: "analytics" },
      { href: `${base}/functions`, label: "Functions", icon: "functions" },
      { href: testCasesPath(base), label: "Test cases", icon: "testCases" },
    ],
    footer: [{ href: orgSettings, label: "Settings", icon: "settings" }],
  };
}

export function orgNav(orgSlug: string, back: string | null): Nav {
  const base = orgSettingsPath(orgSlug);
  return {
    items: [
      ...(back ? [{ href: back, label: "Back to workspace", icon: "back" as const, exact: true }] : []),
      { href: base, label: "General", icon: "settings", exact: true },
      { href: `${base}/members`, label: "Members", icon: "members" },
      { href: `${base}/workspaces`, label: "Workspaces", icon: "workspaces" },
      { href: agentSettingsPath(orgSlug), label: "Agent", icon: "agent" },
      { href: integrationsSettingsPath(orgSlug), label: "Integrations", icon: "integrations" },
      { href: mcpSettingsPath(orgSlug), label: "MCP", icon: "mcp" },
    ],
    footer: [],
  };
}

/** The workspace to open by default: the last one used, else the first. */
export async function defaultWorkspace(access: Access) {
  const last = (await cookies()).get(LAST_WORKSPACE_COOKIE)?.value;
  return access.workspaces.find((w) => `${w.org.slug}/${w.slug}` === last) ?? access.workspaces[0] ?? null;
}
