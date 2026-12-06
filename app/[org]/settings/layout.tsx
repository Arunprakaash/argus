import AppShell from "@/components/AppShell";
import { requireOrg } from "@/lib/tenancy";
import { defaultWorkspace, orgCrumbs, orgNav, orgSettingsPath, shellPrefs, switcherFor } from "@/lib/shell";

export default async function OrgSettingsLayout({ children, params }: { children: React.ReactNode; params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const [{ viewer, org, access }, { tz, collapsed }] = await Promise.all([requireOrg(slug), shellPrefs()]);

  // "Back" goes to the workspace they came from (or the first one) in this org.
  const back = await defaultWorkspace({ ...access, workspaces: access.workspaces.filter((w) => w.org.id === org.id) });

  return (
    <AppShell
      viewer={viewer}
      tz={tz}
      collapsed={collapsed}
      home={back?.path ?? orgSettingsPath(org.slug)}
      nav={orgNav(org.slug, back?.path ?? null)}
      crumbs={orgCrumbs(orgSettingsPath(org.slug))}
      switcher={switcherFor(access)}
      current={{ org: org.slug, workspace: null }}
    >
      {children}
    </AppShell>
  );
}
