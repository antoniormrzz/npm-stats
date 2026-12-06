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
  if (
    request.method !== "GET" ||
    [
      "Cookie",
      "Authorization",
      "Range",
      "If-None-Match",
      "If-Modified-Since",
    ].some((h) => request.headers.has(h)) ||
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
  return new Request(url);
}

export type EdgeStore = Pick<Cache, "match" | "put">;
export async function publicResponse(
  request: Request,
  run: () => Promise<{ value: Response; until: number }>,
  edge?: { store: EdgeStore; waitUntil(work: Promise<unknown>): void },
) {
  const key = publicCacheKey(request);
  if (edge && key) {
    const hit = await edge.store.match(key).catch(() => undefined);
    if (hit) return hit;
  }
  const { value: response, until } = await run();
  if (response.headers.has("Cache-Control")) return response;
  const ttl = Math.min(300, Math.floor((until - Date.now()) / 1000));
  const allowed =
    key &&
    response.status === 200 &&
    ttl > 0 &&
    !response.headers.has("Set-Cookie") &&
    !response.headers.has("Vary");
  response.headers.set(
    "Cache-Control",
    allowed ? "public, max-age=0, s-maxage=" + ttl : "no-store",
  );
  if (edge && key && allowed)
    edge.waitUntil(edge.store.put(key, response.clone()).catch(() => {}));
  return response;
}
