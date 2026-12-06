import { redirect } from "next/navigation";

// Old URL — the page is now Analytics.
export default async function PerformanceRedirect({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const { period } = await searchParams;
  redirect(period ? `/dashboard/analytics?period=${encodeURIComponent(period)}` : "/dashboard/analytics");
}
