import { redirect } from "next/navigation";
import { mcpSettingsPath } from "@/lib/slug";

// MCP moved to org settings (one connection covers every workspace); keep old links working.
export default async function OldMcpPage({ params }: { params: Promise<{ org: string }> }) {
  redirect(mcpSettingsPath((await params).org));
}
