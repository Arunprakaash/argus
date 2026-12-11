import { Suspense } from "react";
import AppShell from "@/components/AppShell";
import SavedViews from "@/components/SavedViews";
import { listSavedViews } from "@/lib/saved-views";
import { WorkspaceProvider } from "@/components/workspace-context";
import { requireWorkspace } from "@/lib/tenancy";
import { getAgentProfile } from "@/lib/settings";
import { AgentProfileProvider } from "@/components/agent-profile-context";
import { orgSettingsPath, shellPrefs, switcherFor, workspaceCrumbs, workspaceNav } from "@/lib/shell";

export default async function WorkspaceLayout({ children, params }: { children: React.ReactNode; params: Promise<{ org: string; workspace: string }> }) {
  const { org, workspace } = await params;
  const [{ viewer, ws, access }, { tz, collapsed }] = await Promise.all([requireWorkspace(org, workspace), shellPrefs()]);
  const [profile, views] = await Promise.all([getAgentProfile(ws.id), listSavedViews(ws, viewer.id)]);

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
        navExtra={<Suspense><SavedViews views={views} sessionsPath={ws.path} workspaceId={ws.id} /></Suspense>}
      >
        {children}
      </AppShell>
    </AgentProfileProvider>
    </WorkspaceProvider>
  );
}
