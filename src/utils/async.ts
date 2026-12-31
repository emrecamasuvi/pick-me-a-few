/**
 * `Promise.allSettled` over `items`, running at most `limit` tasks at once.
 * Results keep the order of `items`; one failing task never hides the others.
 */
export async function mapSettled<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = [];
  for (let start = 0; start < items.length; start += limit) {
    const batch = items.slice(start, start + limit);
    // The async wrapper turns a task that throws synchronously into a rejection as well.
    results.push(...(await Promise.allSettled(batch.map(async (item) => task(item)))));
  }
  return results;
}
