import { defineMiddleware } from "astro:middleware";
import { env } from "cloudflare:workers";

// The app middleware has already served eligible edge hits at this point.
export const onRequest = defineMiddleware(async (context, next) => {
  if (context.isPrerendered) return next();
  const key = context.request.headers.get("CF-Connecting-IP") || "unknown";
  const path = context.url.pathname;
  if (
    (path === "/compare" || path === "/share/compare.png") &&
    env.COMPARE_REQUESTS
  ) {
    const { success: compareOk } = await env.COMPARE_REQUESTS.limit({ key });
    if (!compareOk)
      return new Response("Too many comparison requests. Try again shortly.", {
        status: 429,
        headers: { "Retry-After": "10", "Cache-Control": "no-store" },
      });
  }
  if (
    (path === "/share/package.png" || path === "/share/user.png") &&
    env.SHARE_REQUESTS
  ) {
    const { success: shareOk } = await env.SHARE_REQUESTS.limit({ key });
    if (!shareOk)
      return new Response("Too many share image requests. Try again in a minute.", {
        status: 429,
        headers: { "Retry-After": "60", "Cache-Control": "no-store" },
      });
  }
  const { success } = await env.DYNAMIC_REQUESTS.limit({ key });
  if (!success)
    return new Response("Too many requests. Try again in a minute.", {
      status: 429,
      headers: { "Retry-After": "60", "Cache-Control": "no-store" },
    });
  return next();
});
