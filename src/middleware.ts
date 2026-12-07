import { defineMiddleware } from "astro:middleware";
import { npmAlias } from "./domain/aliases";
import { measureFreshness } from "./server/freshness";
import { publicResponse, type EdgeStore } from "./server/edge-cache";

export const onRequest = defineMiddleware(async (context, next) => {
  if (context.isPrerendered) return next();
  const target = npmAlias(context.url);
  if (target) return context.redirect(target, 308);
  const lifetime = (
    context.locals as { cfContext?: { waitUntil(p: Promise<unknown>): void } }
  ).cfContext;
  const storage = globalThis.caches as
    (CacheStorage & { default?: EdgeStore }) | undefined;
  const store = storage?.default;
  const requestLifetime = lifetime && {
    waitUntil: (p: Promise<unknown>) => lifetime.waitUntil(p),
    dataCache: storage && {
      origin: context.url.origin,
      open: () => storage.open("npmstats-portfolio-v1"),
    },
  };
  return publicResponse(
    context.request,
    () =>
      measureFreshness(async () => {
        const response = await next();
        if (context.url.pathname.startsWith("/api/"))
          response.headers.set("X-Robots-Tag", "noindex");
        return response;
      }, requestLifetime),
    lifetime && store
      ? { store, waitUntil: (p) => lifetime.waitUntil(p) }
      : undefined,
  );
});
