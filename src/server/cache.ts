// Cache only completed values. Concurrent cold reads and stale refreshes share one request.
export function createCache<T>(ttl = 600_000, capacity = 256, now = Date.now) {
  const values = new Map<string, { value: T; expires: number }>();
  const pending = new Map<string, Promise<T>>();
  return async (key: string, load: () => Promise<T>): Promise<T> => {
    const entry = values.get(key);
    if (entry && entry.expires > now()) return entry.value;
    let request = pending.get(key);
    if (!request) {
      request = Promise.resolve()
        .then(load)
        .then((value) => {
          values.delete(key);
          values.set(key, { value, expires: now() + ttl });
          if (values.size > capacity)
            values.delete(values.keys().next().value!);
          return value;
        })
        .finally(() => pending.delete(key));
      pending.set(key, request);
    }
    if (entry) {
      void request.catch(() => {});
      return entry.value;
    }
    return request;
  };
}
