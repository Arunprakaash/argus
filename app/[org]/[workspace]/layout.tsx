import AppShell from "@/components/AppShell";
import { WorkspaceProvider } from "@/components/workspace-context";
import { requireWorkspace } from "@/lib/tenancy";
import { getAgentProfile } from "@/lib/settings";
import { AgentProfileProvider } from "@/components/agent-profile-context";
import { orgSettingsPath, shellPrefs, switcherFor, workspaceCrumbs, workspaceNav } from "@/lib/shell";

export default async function WorkspaceLayout({ children, params }: { children: React.ReactNode; params: Promise<{ org: string; workspace: string }> }) {
  const { org, workspace } = await params;
  const [{ viewer, ws, access }, { tz, collapsed }] = await Promise.all([requireWorkspace(org, workspace), shellPrefs()]);
  const profile = await getAgentProfile(ws.id);

  return (
    <WorkspaceProvider value={ws}>
    <AgentProfileProvider profile={profile}>
      <AppShell
        viewer={viewer}
        tz={tz}
        collapsed={collapsed}
        home={ws.path}
        nav={workspaceNav(ws.path, orgSettingsPath(ws.org.slug))}
        crumbs={workspaceCrumbs(ws.path)}
        switcher={switcherFor(access)}
        current={{ org: ws.org.slug, workspace: ws.slug }}
      >
        {children}
      </AppShell>
    </AgentProfileProvider>
    </WorkspaceProvider>
  );
}
