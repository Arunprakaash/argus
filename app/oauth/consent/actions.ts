"use server";

import { redirect } from "next/navigation";
import { getUserRole } from "@/lib/data";
import { BASE_PERMISSION, permissionsForRole } from "@/lib/mcp/permissions";
import { supabaseServer } from "@/lib/supabase-server";

/** Approve or deny an OAuth authorization request, then send the browser back to the client. */
export async function decide(formData: FormData) {
  const authorizationId = String(formData.get("authorization_id") ?? "");
  const approve = formData.get("decision") === "approve";
  if (!authorizationId) throw new Error("Missing authorization request");

  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in");

  // Same membership rule as the MCP endpoint: no Argus role, no approval.
  if (approve && !permissionsForRole(await getUserRole(user.id)).includes(BASE_PERMISSION)) {
    throw new Error("This account has no Argus access");
  }

  const { data, error } = approve
    ? await supabase.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
    : await supabase.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true });
  if (error || !data?.redirect_url) throw new Error(error?.message ?? "Authorization failed");
  redirect(data.redirect_url);
}
