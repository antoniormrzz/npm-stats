import { defineMiddleware } from "astro:middleware";
import { npmAlias } from "./domain/aliases";
import { measureFreshness } from "./server/freshness";

function cacheable(url: URL) {
  const path = url.pathname;
  const keys = path.startsWith("/package/")
    ? ["period", "source", "depFrom", "depVersion", "pre"]
    : path.startsWith("/user/")
      ? ["period", "page", "sort"]
      : path === "/compare"
        ? ["a", "b", "c", "d", "e", "period", "mode"]
        : path.startsWith("/share/")
          ? ["name", "period"]
          : path === "/api/releases"
            ? ["name", "version", "from", "pre"]
            : ["/", "/about", "/sponsor", "/search"].includes(path)
              ? []
              : undefined;
  return (
    keys &&
    [...url.searchParams.keys()].every(
      (k) => keys.includes(k) && url.searchParams.getAll(k).length === 1,
    )
  );
}

export const onRequest = defineMiddleware(async (context, next) => {
  const target = npmAlias(context.url);
  if (target) return context.redirect(target, 308);
  const lifetime = (
    context.locals as { cfContext?: { waitUntil(p: Promise<unknown>): void } }
  ).cfContext;
  const { value: response, until } = await measureFreshness(next, lifetime);
  if (context.url.pathname.startsWith("/api/"))
    response.headers.set("X-Robots-Tag", "noindex");
  if (!response.headers.has("Cache-Control")) {
    const ttl = Math.min(300, Math.floor((until - Date.now()) / 1000));
    const publicRead =
      context.request.method === "GET" &&
      response.status === 200 &&
      cacheable(context.url) &&
      !response.headers.has("Set-Cookie") &&
      !context.request.headers.has("Authorization") &&
      !context.request.headers.has("Cookie");
    response.headers.set(
      "Cache-Control",
      publicRead && ttl > 0 ? "public, max-age=0, s-maxage=" + ttl : "no-store",
    );
  }
  return response;
});
