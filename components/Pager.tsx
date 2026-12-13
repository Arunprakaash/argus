"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronLeftIcon, ChevronRightIcon } from "./icons";
import { PAGE_SIZE } from "@/lib/paging";

/** "1–9 of 63  ‹ 1 / 7 ›" for a paged list; pages are the `page` URL param. */
export default function Pager({ page, total, totalPages }: { page: number; total: number; totalPages: number }) {
  const params = useSearchParams();
  if (totalPages <= 1) return null;

  const href = (p: number) => {
    const next = new URLSearchParams(params.toString());
    next.set("page", String(p));
    return `?${next.toString()}`;
  };
  const from = (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);

  return (
    <nav className="pager" aria-label="Pages">
      <span className="pg-info">{from}–{to} of {total}</span>
      <div className="filter-group">
        <Step to={page > 1 ? href(page - 1) : null} label="Previous page"><ChevronLeftIcon size={16} /></Step>
        <span className="pg-curr" aria-current="page">{page} / {totalPages}</span>
        <Step to={page < totalPages ? href(page + 1) : null} label="Next page"><ChevronRightIcon size={16} /></Step>
      </div>
    </nav>
  );
}

function Step({ to, label, children }: { to: string | null; label: string; children: React.ReactNode }) {
  return to
    ? <Link href={to} className="pill pg-step" aria-label={label} title={label}>{children}</Link>
    : <span className="pill pg-step" aria-label={label} aria-disabled="true">{children}</span>;
}
