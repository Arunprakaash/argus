import { notFound } from "next/navigation";
import { authorFromEmail } from "@/lib/author";
import { getSessionDetail } from "@/lib/data";
import { supabaseServer } from "@/lib/supabase-server";
import SessionView from "@/components/SessionView";

export const dynamic = "force-dynamic";

export default async function SessionDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [d, supabase] = await Promise.all([getSessionDetail(id), supabaseServer()]);
  if (!d) notFound();

  const { data } = await supabase.auth.getClaims();
  const email = typeof data?.claims?.email === "string" ? data.claims.email : undefined;
  const authorLabel = authorFromEmail(email);

  return <SessionView data={d} authorLabel={authorLabel} />;
}
