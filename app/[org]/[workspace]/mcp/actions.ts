"use server";

import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase-server";

/** Revoke the signed-in user's grant to one OAuth client; its tokens stop working. */
export async function revokeApp(formData: FormData) {
  const clientId = String(formData.get("client_id") ?? "");
  if (!clientId) throw new Error("Missing client");
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.oauth.revokeGrant({ clientId });
  if (error) throw new Error(error.message);
  revalidatePath("/[org]/[workspace]/mcp", "page");
}
