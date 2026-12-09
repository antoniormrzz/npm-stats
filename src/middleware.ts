import { defineMiddleware } from "astro:middleware";
import { npmAlias } from "./domain/aliases";
import { measureFreshness } from "./server/freshness";
import { publicResponse, type EdgeStore } from "./server/edge-cache";

export const onRequest = defineMiddleware(async (context, next) => {
  if (context.isPrerendered) return next();
  function secure(response: Response) {
    const result = new Response(response.body, response);
    result.headers.set("X-Content-Type-Options", "nosniff");
    result.headers.set("X-Frame-Options", "DENY");
    result.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    if (context.url.protocol === "https:")
      result.headers.set("Strict-Transport-Security", "max-age=31536000");
    const api = new URL(
      process.env.NPMSTATS_DOWNLOADS || "https://api.npmjs.org",
    );
    // Preserve Astro's build-generated script and style policy.
    result.headers.append(
      "Content-Security-Policy",
      "frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'" +
        (import.meta.env.PROD
          ? "; connect-src 'self' " +
            api.origin +
            " https://data.jsdelivr.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com"
          : ""),
    );
    return result;
  }
  if (!["GET", "HEAD"].includes(context.request.method))
    return secure(
      new Response(null, {
        status: 405,
        headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" },
      }),
    );
  const target = npmAlias(context.url);
  if (target) return secure(context.redirect(target, 308));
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
  return secure(
    await publicResponse(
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
    ),
  );
});
