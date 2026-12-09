import { defineMiddleware } from "astro:middleware";
import { env } from "cloudflare:workers";

// The app middleware has already served eligible edge hits at this point.
export const onRequest = defineMiddleware(async (context, next) => {
  if (context.isPrerendered) return next();
  const key = context.request.headers.get("CF-Connecting-IP") || "unknown";
  const { success } = await env.DYNAMIC_REQUESTS.limit({ key });
  if (!success)
    return new Response("Too many requests. Try again in a minute.", {
      status: 429,
      headers: { "Retry-After": "60", "Cache-Control": "no-store" },
    });
  return next();
});
