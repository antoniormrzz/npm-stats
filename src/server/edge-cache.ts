import {
  periods,
  validName,
  nameFromPath,
  pageOf,
} from "../domain/packages.ts";
import { sortModes } from "../domain/listings.ts";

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
  // GA cookies are consumed in the visitor's browser. The server renders the
  // same public document for these visitors and first-time visitors.
  const cookies = request.headers.get("Cookie");
  const privateCookies =
    cookies &&
    cookies
      .split(";")
      .some((pair) => !/^_ga(?:_[A-Za-z0-9]+)?=[^;]*$/.test(pair.trim()));
  if (
    (request.method !== "GET" && request.method !== "HEAD") ||
    privateCookies ||
    ["Authorization", "Range", "If-None-Match", "If-Modified-Since"].some((h) =>
      request.headers.has(h),
    ) ||
    /no-cache|no-store|max-age=0/i.test(
      request.headers.get("Cache-Control") ?? "",
    )
  )
    return;
  const path = url.pathname;
  let keys: string[];
  if (path.startsWith("/package/") && pkg(nameFromPath(path, "package")))
    keys = ["period", "source", "depFrom", "depVersion", "pre"];
  else if (
    path.startsWith("/user/") &&
    nameFromPath(path, "user") &&
    path.length <= 230
  )
    keys = ["period", "page", "sort"];
  else if (path === "/compare")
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
  else if (["/", "/about", "/sponsor", "/search"].includes(path)) keys = [];
  else return;
  for (const [key, value] of url.searchParams) {
    const valid =
      validators[key] ??
      (["depVersion", "depFrom", "version", "from"].includes(key)
        ? version
        : pkg);
    if (
      !keys.includes(key) ||
      url.searchParams.getAll(key).length !== 1 ||
      !valid(value)
    )
      return;
  }
  url.searchParams.sort();
  // Prior releases cached HTML without Astro's script policy under the public URL.
  url.searchParams.set("_responseVersion", "2");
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
    const pinnedTypes = key && new URL(key.url).pathname === "/api/types";
    const ttl = Math.min(
      pinnedTypes ? 86400 : 300,
      Math.floor((until - Date.now()) / 1000),
    );
    const allowed =
      key &&
      response.status === 200 &&
      ttl > 0 &&
      !response.headers.has("Set-Cookie") &&
      !response.headers.has("Vary");
    response.headers.set(
      "Cache-Control",
      allowed
        ? "public, max-age=" +
            (pinnedTypes ? Math.min(ttl, 300) : 0) +
            ", s-maxage=" +
            ttl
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
