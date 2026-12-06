import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase-server";
import { safeNextPath } from "@/lib/safe-redirect";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// OAuth / magic-link callback: exchange the code for a session cookie, then redirect.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const next = safeNextPath(url.searchParams.get("next"));

  // Sign-in refused (e.g. the invite-only hook rejected a new Google account).
  const refused = url.searchParams.get("error_description") ?? url.searchParams.get("error");
  if (refused) {
    return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(refused)}`, url.origin));
  }

  if (code) {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(error.message)}`, url.origin));
    }
  }
  return NextResponse.redirect(new URL(next, url.origin));
}
