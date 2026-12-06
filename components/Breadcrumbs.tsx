"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useBreadcrumbTail } from "./breadcrumb-context";

/** Top-level sections by path prefix; anything else is Sessions. */
const SECTIONS = [
  { prefix: "/dashboard/analytics", label: "Analytics" },
  { prefix: "/dashboard/integrations", label: "Integrations" },
  { prefix: "/dashboard/mcp", label: "MCP" },
  { prefix: "/dashboard/functions", label: "Functions" },
];

export default function Breadcrumbs() {
  const path = usePathname();
  const { tail } = useBreadcrumbTail();

  if (/^\/dashboard\/sessions\/.+/.test(path)) {
    return (
      <div className="crumb">
        <Link href="/dashboard">Sessions</Link>
        <span className="sep">/</span>
        <b>{tail || "Session"}</b>
      </div>
    );
  }
  const section = SECTIONS.find((s) => path.startsWith(s.prefix));
  return (
    <div className="crumb">
      <b>{section?.label ?? "Sessions"}</b>
    </div>
  );
}
