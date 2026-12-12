// Supabase returns at most 1000 rows per request, without saying that it cut the list short.
const PAGE = 1000;

/** Every row of a query. `page` must apply a stable order and `.range(from, to)`. */
export async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    // Totals built from part of the data would be wrong, so fail loudly instead.
    if (error) throw new Error(`Could not read the data: ${error.message}`);
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE) return rows;
  }
}
