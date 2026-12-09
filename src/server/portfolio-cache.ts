import {
  currentLifetime,
  limitFreshness,
  measureFreshness,
} from "./freshness.ts";

// Store only app-generated JSON in a separate Cache API namespace. Keys are
// internal to the application. Visitor URLs never serve these representations.
export async function sharedPortfolio<T>(
  path: string,
  ttl: (value: T) => number | undefined,
  load: () => Promise<T>,
  fallback?: {
    retainFor: (value: T) => number;
    onError: (error: unknown) => boolean;
  },
): Promise<T> {
  const lifetime = currentLifetime();
  const dataCache = lifetime?.dataCache;
  if (!dataCache) return load();
  const store = await dataCache.open().catch(() => undefined);
  if (!store) return load();
  const key = new Request(new URL(path, dataCache.origin));
  const hit = await store.match(key).catch(() => undefined);
  let previous: { value: T; expires: number } | undefined;
  if (hit) {
    const until = Number(hit.headers.get("X-Fresh-Until"));
    if (until > Date.now() || (until > 0 && fallback)) {
      try {
        const value = (await hit.json()) as T;
        if (until > Date.now()) {
          limitFreshness(until);
          return value;
        }
        if (fallback)
          previous = { value, expires: until + fallback.retainFor(value) };
      } catch {
        // A truncated cached body can be reconstructed from npm.
      }
    } else await hit.body?.cancel();
  }
  const started = Date.now();
  let result;
  try {
    result = await measureFreshness(load);
  } catch (error) {
    if (
      !previous ||
      previous.expires <= Date.now() ||
      !fallback?.onError(error)
    )
      throw error;
    limitFreshness(0);
    return previous.value;
  }
  const duration = ttl(result.value);
  if (duration === undefined) {
    limitFreshness(result.until);
    return result.value;
  }
  const until = Math.min(result.until, started + duration);
  limitFreshness(until);
  if (until > Date.now()) {
    const seconds = Math.ceil(
      (until + (fallback?.retainFor(result.value) ?? 0) - Date.now()) / 1000,
    );
    const json = JSON.stringify(result.value);
    if (Buffer.byteLength(json) <= 2 * 1024 * 1024) {
      const response = new Response(json, {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "public, max-age=" + seconds,
          "X-Fresh-Until": String(until),
        },
      });
      lifetime.waitUntil(store.put(key, response).catch(() => {}));
    }
  }
  return result.value;
}
