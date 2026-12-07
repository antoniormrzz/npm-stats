import {
  currentLifetime,
  limitFreshness,
  measureFreshness,
} from "./freshness.ts";

// Store only app-generated JSON in a separate Cache API namespace. Keys are
// internal to the application. Visitor URLs never serve these representations.
export async function sharedPortfolio<T>(
  path: string,
  ttl: (value: T) => number,
  load: () => Promise<T>,
): Promise<T> {
  const lifetime = currentLifetime();
  const dataCache = lifetime?.dataCache;
  if (!dataCache) return load();
  const store = await dataCache.open().catch(() => undefined);
  if (!store) return load();
  const key = new Request(new URL(path, dataCache.origin));
  const hit = await store.match(key).catch(() => undefined);
  if (hit) {
    const until = Number(hit.headers.get("X-Fresh-Until"));
    if (until > Date.now()) {
      try {
        const result = (await hit.json()) as T;
        limitFreshness(until);
        return result;
      } catch {
        // A truncated cached body can be reconstructed from npm.
      }
    } else await hit.body?.cancel();
  }
  const started = Date.now();
  const result = await measureFreshness(load);
  const until = Math.min(result.until, started + ttl(result.value));
  limitFreshness(until);
  const seconds = Math.floor((until - Date.now()) / 1000);
  if (seconds > 0) {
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
