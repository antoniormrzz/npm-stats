import { defineMiddleware } from "astro:middleware";
import { npmAlias } from "./domain/aliases";
export const onRequest = defineMiddleware((context, next) => {
  const target = npmAlias(context.url);
  return target ? context.redirect(target, 308) : next();
});
