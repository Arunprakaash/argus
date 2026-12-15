// Saved views: a named Sessions filter. Client-safe; reads: lib/saved-views.ts,
// table: supabase/migrations/0029_views_moments_test_cases.sql.

/** The Sessions list's filter parameters, in the order a view stores them. Paging isn't part of a view. */
export const SESSION_FILTER_PARAMS = ["q", "status", "issue", "tests", "period", "from", "to"] as const;
export type SessionFilterParam = (typeof SESSION_FILTER_PARAMS)[number];
export type SessionFilters = Partial<Record<SessionFilterParam, string>>;

/** Same limits as the table's checks. */
export const VIEW_LIMITS = { name: 60, query: 2000 } as const;

/** The filter part of a Sessions URL's query, normalised so equal filters give equal strings ("" = no filter). */
export function viewQuery(params: URLSearchParams): string {
  const out = new URLSearchParams();
  for (const key of SESSION_FILTER_PARAMS) {
    const v = params.get(key)?.trim();
    if (v) out.set(key, v);
  }
  return out.toString();
}

/** A view as the sidebar shows it. */
export type SavedViewLink = {
  id: string;
  name: string;
  /** Normalised filter query (see viewQuery). */
  query: string;
  shared: boolean;
  /** Saved by the viewer. */
  mine: boolean;
  canDelete: boolean;
};
