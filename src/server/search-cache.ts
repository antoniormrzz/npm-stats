import { pendingForRequest } from "./freshness.ts";
import { cacheEvents } from "./cache.ts";
// One upstream request per key. An abandoned consumer cannot cancel another consumer's lookup.
export function searchCache<T>(
  ttl: (value: T) => number,
  byteBudget = 1024 * 1024,
) {
  const values = new Map<
    string,
    { value: T; expires: number; bytes: number }
  >();
  let retained = 0;
  function remove(key: string) {
    retained -= values.get(key)?.bytes ?? 0;
    values.delete(key);
  }
  type Pending = {
    controller: AbortController;
    result: Promise<T>;
    consumers: number;
  };
  const shared = new Map<string, Pending>(),
    id = Symbol();
  function peek(key: string) {
    const entry = values.get(key);
    if (entry && entry.expires > Date.now()) return entry.value;
    remove(key);
  }
  async function read(
    key: string,
    signal: AbortSignal,
    load: (signal: AbortSignal) => Promise<T>,
  ) {
    const pending = pendingForRequest(id, shared);
    signal.throwIfAborted();
    const cached = peek(key);
    if (cacheEvents.hasSubscribers)
      cacheEvents.publish(
        cached !== undefined ? "hit" : pending.has(key) ? "joined" : "miss",
      );
    if (cached !== undefined) return cached;
    let entry = pending.get(key);
    if (!entry) {
      const controller = new AbortController();
      const result = load(controller.signal)
        .then((value) => {
          controller.signal.throwIfAborted();
          const bytes = 2 * (key.length + JSON.stringify(value).length) + 64;
          remove(key);
          if (bytes <= byteBudget) {
            if (cacheEvents.hasSubscribers) cacheEvents.publish("write");
            values.set(key, { value, expires: Date.now() + ttl(value), bytes });
            retained += bytes;
            while (values.size > 256 || retained > byteBudget)
              remove(values.keys().next().value!);
          }
          return value;
        })
        .finally(() => {
          if (pending.get(key)?.controller === controller) pending.delete(key);
        });
      entry = { controller, result, consumers: 0 };
      pending.set(key, entry);
    }
    const current = entry;
    current.consumers++;
    return new Promise<T>((resolve, reject) => {
      function release() {
        signal.removeEventListener("abort", abort);
        current.consumers--;
      }
      function abort() {
        release();
        if (!current.consumers && pending.get(key) === current) {
          pending.delete(key);
          current.controller.abort();
        }
        reject(signal.reason);
      }
      signal.addEventListener("abort", abort, { once: true });
      current.result.then(resolve, reject).finally(() => {
        if (!signal.aborted) release();
      });
    });
  }
  return { read, peek };
}
