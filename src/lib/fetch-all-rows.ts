// The data service returns at most a fixed number of rows per request (1,000 by
// default), silently. A list that can grow past that must be read page by page.
// `page` must apply a stable order that ends in a unique column, so rows cannot
// shift between pages. A short page is not the end: the service's cap may be
// lower than the page size requested, so reading stops only on an empty page,
// or, when the request asked for an exact count, once that many rows arrived.
export const ROW_PAGE_SIZE = 500;

type Page<T> = PromiseLike<{ data: T[] | null; error: unknown; count?: number | null }>;

export async function fetchAllRows<T = any>(page: (from: number, to: number) => Page<T>): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, error, count } = await page(rows.length, rows.length + ROW_PAGE_SIZE - 1);
    if (error) throw error;
    if (!data?.length) return rows;
    rows.push(...data);
    if (typeof count === 'number' && rows.length >= count) return rows;
  }
}

// Reads every row matching a long id list. Ids are sent in small groups so the
// request address stays short, and each group is read to its last page.
export async function fetchAllRowsForIds<T = any>(
  ids: string[],
  page: (idGroup: string[], from: number, to: number) => Page<T>,
  groupSize = 100,
): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < ids.length; i += groupSize) {
    const group = ids.slice(i, i + groupSize);
    rows.push(...await fetchAllRows<T>((from, to) => page(group, from, to)));
  }
  return rows;
}
