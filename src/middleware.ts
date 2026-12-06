import { defineMiddleware } from "astro:middleware";
import { npmAlias } from "./domain/aliases";
export const onRequest = defineMiddleware(async (context, next) => {
  const target = npmAlias(context.url);
  if (target) return context.redirect(target, 308);
  const response = await next();
  if (context.url.pathname.startsWith("/api/"))
    response.headers.set("X-Robots-Tag", "noindex");
  return response;
});
