import { channel } from "node:diagnostics_channel";
export const cacheEvents = channel("npmstats.cache");
// Share cold reads and refreshes. Only completed values qualify for stale service.
type CacheOptions<T> = {
  ttl?: number | ((value: T) => number);
  capacity?: number;
  now?: () => number;
  staleFor?: number;
  retryDelay?: number;
  invalidateOn?: (error: unknown) => boolean;
};

export function createCache<T>({
  ttl = 600_000,
  capacity = 256,
  now = Date.now,
  staleFor = 3_600_000,
  retryDelay = 30_000,
  invalidateOn,
}: CacheOptions<T> = {}) {
  type Entry = { value: T; expires: number; retryAt: number; error?: unknown };
  const values = new Map<string, Entry>();
  const pending = new Map<string, Promise<T>>();
  const read = async (key: string, load: () => Promise<T>): Promise<T> => {
    const entry = values.get(key);
    const time = now();
    if (cacheEvents.hasSubscribers)
      cacheEvents.publish(
        entry && time < entry.expires
          ? "hit"
          : pending.has(key)
            ? "joined"
            : "miss",
      );
    if (entry && time < entry.expires) return entry.value;
    const stale = entry && time < entry.expires + staleFor;
    if (entry && time < entry.retryAt) {
      if (stale) return entry.value;
      throw entry.error;
    }

    let request = pending.get(key);
    if (!request) {
      request = Promise.resolve()
        .then(load)
        .then((value) => {
          if (cacheEvents.hasSubscribers) cacheEvents.publish("write");
          values.delete(key);
          values.set(key, {
            value,
            expires: now() + (typeof ttl === "function" ? ttl(value) : ttl),
            retryAt: 0,
          });
          if (values.size > capacity)
            values.delete(values.keys().next().value!);
          return value;
        })
        .catch((error: unknown) => {
          if (invalidateOn?.(error)) values.delete(key);
          else if (entry) {
            entry.retryAt = now() + retryDelay;
            entry.error = error;
          }
          throw error;
        })
        .finally(() => pending.delete(key));
      pending.set(key, request);
    }
    if (stale) {
      void request.catch(() => {});
      return entry.value;
    }
    return request;
  };
  return Object.assign(read, {
    peek(key: string) {
      const entry = values.get(key);
      return entry && now() < entry.expires + staleFor
        ? entry.value
        : undefined;
    },
  });
}
