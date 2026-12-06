import { supabaseServer } from "@/lib/supabase-server";
import { getRequestTimeZone } from "@/lib/tz-server";
import { cookies } from "next/headers";
import AppShell from "@/components/AppShell";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = await supabaseServer();
  // getClaims verifies the JWT locally against the project's JWKS (ES256), so no
  // round trip to Supabase Auth on every navigation (getUser made one each time).
  const [{ data }, tz, jar] = await Promise.all([supabase.auth.getClaims(), getRequestTimeZone(), cookies()]);
  const email = typeof data?.claims?.email === "string" ? data.claims.email : "";

  const collapsed = jar.get("argus_sidebar")?.value === "collapsed";

  return <AppShell email={email} tz={tz} collapsed={collapsed}>{children}</AppShell>;
}
