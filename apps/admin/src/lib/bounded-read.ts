/** Rejects a read that outlives its deadline; a late result is ignored. */
export function boundedRead<T>(
  read: () => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("editorial_inventory_timeout")),
      timeoutMs,
    );
  });
  return Promise.race([Promise.resolve().then(read), deadline]).finally(() =>
    clearTimeout(timer),
  );
}
