// Shared by the app (lib/db-pages.ts) and the Edge Functions.
// PostgREST returns at most this many rows per request (Supabase's max_rows),
// whatever .limit() asks for. Reading more means paging.
export const DB_ROW_CAP = 1000;

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** Every row of a query, paged past the row cap. `page(from, to)` must apply a stable order and .range(from, to). */
export async function allRows<T>(label: string, page: (from: number, to: number) => Page<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += DB_ROW_CAP) {
    const { data, error } = await page(from, from + DB_ROW_CAP - 1);
    if (error) throw new Error(`${label}: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < DB_ROW_CAP) return rows;
  }
}
