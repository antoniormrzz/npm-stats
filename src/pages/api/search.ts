import type { APIRoute } from "astro";
import {
  normalizeQuery,
  maxQueryLength,
  type Suggestions,
} from "../../domain/search";
import { searchRegistry, searchSignal } from "../../server/search";

export const GET: APIRoute = async ({ url, request }) => {
  const q = normalizeQuery(url.searchParams.get("q") || "");
  if (q.length < 2 || q.length > maxQueryLength)
    return new Response(null, { status: 400 });
  const matches = await searchRegistry(q, 1, searchSignal(request.signal));
  const packages = matches.results?.packages.map((p) => p.name) ?? [];
  if (matches.extraPackage) packages.unshift(q);
  const result: Suggestions = {
    user: matches.user,
    packages: packages.slice(0, 6),
    partial:
      !matches.results || matches.userUnavailable || matches.exactUnavailable,
  };
  return Response.json(
    result,
    result.partial ? { headers: { "Cache-Control": "no-store" } } : undefined,
  );
};
