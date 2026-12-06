"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useBreadcrumbTail } from "./breadcrumb-context";

/** Sections under a base path; the first whose prefix matches names the page. */
export type Crumbs = { base: string; home: string; sections: { prefix: string; label: string }[]; detail?: { pattern: string; parent: string } };

export default function Breadcrumbs({ crumbs }: { crumbs: Crumbs }) {
  const path = usePathname();
  const { tail } = useBreadcrumbTail();

  if (crumbs.detail && new RegExp(`^${crumbs.base}${crumbs.detail.pattern}`).test(path)) {
    return (
      <div className="crumb">
        <Link href={crumbs.base}>{crumbs.detail.parent}</Link>
        <span className="sep">/</span>
        <b>{tail || "Session"}</b>
      </div>
    );
  }
  const section = [...crumbs.sections]
    .sort((a, b) => b.prefix.length - a.prefix.length)
    .find((s) => path === `${crumbs.base}${s.prefix}` || path.startsWith(`${crumbs.base}${s.prefix}/`));
  return (
    <div className="crumb">
      <b>{section?.label ?? crumbs.home}</b>
    </div>
  );
}
