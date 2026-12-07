import { channel } from "node:diagnostics_channel";
import {
  finishRefresh,
  limitFreshness,
  measureFreshness,
  pendingForRequest,
} from "./freshness.ts";
export const cacheEvents = channel("npmstats.cache");
type CacheOptions<T> = {
  ttl?: number | ((value: T, key: string) => number);
  capacity?: number;
  now?: () => number;
  staleFor?: number;
  retryDelay?: number;
  negativeFor?: number;
  invalidateOn?: (error: unknown) => boolean;
  bytes?: { max: number; size: (value: T) => number };
};
export function createCache<T>({
  ttl = 600_000,
  capacity = 256,
  now = () => Date.now(),
  staleFor = 3_600_000,
  retryDelay = 30_000,
  invalidateOn,
  negativeFor = 0,
  bytes,
}: CacheOptions<T> = {}) {
  type Entry = {
    value: T;
    expires: number;
    size: number;
    retryAt: number;
    refreshingUntil?: number;
    error?: unknown;
  };
  const values = new Map<string, Entry>(),
    shared = new Map<string, Promise<Entry>>(),
    id = Symbol();
  const misses = new Map<string, { expires: number; error: unknown }>();
  let used = 0;
  function remove(key: string) {
    used -= values.get(key)?.size ?? 0;
    values.delete(key);
  }
  function take(entry: Entry) {
    limitFreshness(entry.expires);
    return entry.value;
  }
  async function read(key: string, load: () => Promise<T>): Promise<T> {
    const pending = pendingForRequest(id, shared);
    const entry = values.get(key),
      time = now();
    const miss = misses.get(key);
    if (miss && time < miss.expires) {
      limitFreshness(miss.expires);
      throw miss.error;
    }
    misses.delete(key);
    if (cacheEvents.hasSubscribers)
      cacheEvents.publish(
        entry && time < entry.expires
          ? "hit"
          : pending.has(key)
            ? "joined"
            : "miss",
      );
    if (entry && time < entry.expires) return take(entry);
    const stale = entry && time < entry.expires + staleFor;
    // Other Worker invocations may use the same stale value while its owner
    // refreshes. Share the deadline only, never the in-flight network promise.
    if (stale && time < (entry.refreshingUntil ?? 0)) return take(entry);
    if (entry && time < entry.retryAt) {
      if (stale) return take(entry);
      limitFreshness(0);
      throw entry.error;
    }
    let request = pending.get(key);
    if (!request) {
      if (stale) entry.refreshingUntil = time + 30_000;
      request = measureFreshness(load)
        .then(({ value, until }) => {
          const size = bytes ? bytes.size(value) + 2 * key.length : 0;
          const fresh: Entry = {
            value,
            expires: Math.min(
              until,
              time + (typeof ttl === "function" ? ttl(value, key) : ttl),
            ),
            size,
            retryAt: 0,
          };
          misses.delete(key);
          remove(key);
          if ((!bytes || size <= bytes.max) && fresh.expires > now()) {
            used += size;
            values.set(key, fresh);
            if (cacheEvents.hasSubscribers) cacheEvents.publish("write");
            while (values.size > capacity || (bytes && used > bytes.max))
              remove(values.keys().next().value!);
          }
          return fresh;
        })
        .catch((error) => {
          if (invalidateOn?.(error)) {
            remove(key);
            if (negativeFor) {
              misses.set(key, { expires: now() + negativeFor, error });
              if (misses.size > capacity)
                misses.delete(misses.keys().next().value!);
            }
          } else if (entry) {
            entry.retryAt = now() + retryDelay;
            entry.error = error;
          }
          throw error;
        })
        .finally(() => {
          pending.delete(key);
          if (stale && entry.refreshingUntil === time + 30_000)
            delete entry.refreshingUntil;
        });
      pending.set(key, request);
    }
    if (stale) {
      finishRefresh(request);
      return take(entry);
    }
    try {
      return take(await request);
    } catch (error) {
      limitFreshness(0);
      throw error;
    }
  }
  return Object.assign(read, {
    confirmedMissing(key: string) {
      return (misses.get(key)?.expires ?? 0) > now();
    },
    peek(key: string) {
      const entry = values.get(key);
      return entry && now() < entry.expires ? take(entry) : undefined;
    },
  });
}
