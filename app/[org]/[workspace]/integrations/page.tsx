import { redirect } from "next/navigation";
import { integrationsSettingsPath } from "@/lib/slug";

// Integrations moved to org settings; keep old links working.
export default async function OldIntegrationsPage({ params }: { params: Promise<{ org: string; workspace: string }> }) {
  const { org, workspace } = await params;
  redirect(integrationsSettingsPath(org, workspace));
}
