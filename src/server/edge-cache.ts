import {
  periods,
  validName,
  nameFromPath,
  packagePath,
  pageOf,
} from "../domain/packages.ts";
import { sortModes } from "../domain/listings.ts";
import { maxQueryLength, normalizeQuery } from "../domain/search.ts";

const validators: Record<string, (s: string) => boolean> = {
  period: (s) => Object.hasOwn(periods, s),
  sort: (s) => Object.hasOwn(sortModes, s),
  page: (s) => /^\d{1,8}$/.test(s) && pageOf(s) > 0,
  source: (s) => s === "jsdelivr",
  mode: (s) => s === "growth" || s === "downloads",
  pre: (s) => s === "1" || s === "0",
};
const version = (s: string) => /^[\w.+-]{1,256}$/.test(s);
const pkg = (s: string) => s.length <= 214 && validName(s, "package");
export function publicCacheKey(request: Request) {
  const url = new URL(request.url);
  // All served pages and public APIs are anonymous: ignore incoming cookies
  // and client Cache-Control directives so callers cannot force cache bypasses.
  if (
    (request.method !== "GET" && request.method !== "HEAD") ||
    ["Authorization", "Range", "If-None-Match", "If-Modified-Since"].some((h) =>
      request.headers.has(h),
    )
  )
    return;
  const path = url.pathname;
  let keys: string[];
  if (path.startsWith("/package/")) {
    const name = nameFromPath(path, "package");
    if (!pkg(name)) return;
    url.pathname = "/package/" + packagePath(name);
    keys = ["period", "source", "depFrom", "depVersion", "pre"];
  } else if (
    path.startsWith("/user/") &&
    nameFromPath(path, "user") &&
    path.length <= 230
  )
    keys = ["period", "page", "sort"];
  else if (path === "/compare" || path === "/share/compare.png")
    keys = ["a", "b", "c", "d", "e", "period", "mode"];
  else if (path === "/share/package.png" || path === "/share/user.png")
    keys = ["name", "period"];
  else if (
    path === "/api/types" &&
    url.searchParams.has("name") &&
    url.searchParams.has("version")
  )
    keys = ["name", "version"];
  else if (path === "/api/releases") keys = ["name", "version", "from", "pre"];
  else if (path === "/api/search") {
    const q = normalizeQuery(url.searchParams.get("q") || "");
    if (q.length < 2 || q.length > maxQueryLength) return;
    url.search = "";
    url.searchParams.set("q", q);
    url.searchParams.set("_responseVersion", "4");
    return new Request(url);
  } else if (["/", "/about", "/sponsor", "/privacy"].includes(path)) keys = [];
  else if (path === "/search") {
    if (
      ["q", "page", "period", "lookup"].some((p) => url.searchParams.has(p))
    )
      return;
    keys = [];
  } else return;
  for (const key of [...new Set(url.searchParams.keys())]) {
    if (!keys.includes(key)) {
      url.searchParams.delete(key);
      continue;
    }
    const values = url.searchParams.getAll(key);
    const valid =
      validators[key] ??
      (["depVersion", "depFrom", "version", "from"].includes(key)
        ? version
        : pkg);
    if (values.length !== 1 || !valid(values[0])) return;
  }
  url.searchParams.sort();
  // Cached HTML carries the script policy from the release that rendered it.
  url.searchParams.set("_responseVersion", "4");
  return new Request(url);
}

export type EdgeStore = Pick<Cache, "match" | "put">;
// Share only a ticket, never a Response, stream or request-bound I/O promise.
// On a simultaneous miss a reader briefly waits for this isolate's first edge
// write. Independent isolates and slow/aborted writers still work independently.
const writers = new Map<string, { expires: number }>();
async function cacheHit(store: EdgeStore, key: Request) {
  const hit = await store.match(key).catch(() => undefined);
  if (!hit) return;
  const response = new Response(hit.body, hit);
  response.headers.append("Server-Timing", 'edge-cache;desc="HIT"');
  return response;
}
export async function publicResponse(
  request: Request,
  run: () => Promise<{ value: Response; until: number }>,
  edge?: { store: EdgeStore; waitUntil(work: Promise<unknown>): void },
) {
  const key = publicCacheKey(request);
  // Crawlers can inspect cached GET headers. A cold HEAD must never populate
  // the GET cache with a bodyless response.
  if (request.method === "HEAD" && edge && key) {
    const hit = await cacheHit(edge.store, key);
    if (hit) {
      if (hit.body) edge.waitUntil(hit.body.cancel().catch(() => {}));
      return new Response(null, hit);
    }
  }
  let ticket: { expires: number } | undefined;
  function release() {
    if (ticket && key && writers.get(key.url) === ticket)
      writers.delete(key.url);
  }
  if (edge && key && request.method === "GET") {
    const hit = await cacheHit(edge.store, key);
    if (hit) return hit;
    const existing = writers.get(key.url);
    if (existing && existing.expires > Date.now()) {
      for (const pause of [25, 50, 100, 175, 250]) {
        await new Promise((resolve) => setTimeout(resolve, pause));
        if (writers.get(key.url) !== existing || Date.now() >= existing.expires)
          break;
      }
      const filled = await cacheHit(edge.store, key);
      if (filled) return filled;
    }
    if (writers.size >= 128) {
      for (const [url, writer] of writers)
        if (writer.expires <= Date.now()) writers.delete(url);
    }
    if (writers.size < 128 || existing) {
      ticket = { expires: Date.now() + 600 };
      writers.set(key.url, ticket);
    }
  }
  let writing = false;
  try {
    const { value: response, until } = await run();
    if (response.headers.has("Cache-Control")) return response;
    const pathname = key ? new URL(key.url).pathname : "";
    const pinnedTypes = pathname === "/api/types";
    const shareCompare = pathname === "/share/compare.png";
    const shareCard =
      pathname === "/share/package.png" || pathname === "/share/user.png";
    const ttl = shareCompare
      ? 7 * 86400
      : shareCard
        ? 86400
        : Math.min(
            pinnedTypes ? 48 * 3600 : 300,
            Math.floor((until - Date.now()) / 1000),
          );
    const browserMaxAge =
      shareCompare || shareCard
        ? Math.min(ttl, 3600)
        : pinnedTypes
          ? Math.min(ttl, 300)
          : 0;
    const allowed =
      key &&
      response.status === 200 &&
      ttl > 0 &&
      !response.headers.has("Set-Cookie") &&
      !response.headers.has("Vary");
    response.headers.set(
      "Cache-Control",
      allowed
        ? "public, max-age=" + browserMaxAge + ", s-maxage=" + ttl
        : "no-store",
    );
    if (edge && key && allowed && request.method === "GET") {
      const write = edge.store
        .put(key, response.clone())
        .catch(() => {})
        .finally(release);
      edge.waitUntil(write);
      writing = true;
    }
    return response;
  } finally {
    if (!writing) release();
  }
}
