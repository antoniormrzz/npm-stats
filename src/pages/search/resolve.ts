import type { APIRoute } from "astro";
import { detailUrl } from "../../domain/packages";
import { normalizeQuery, maxQueryLength } from "../../domain/search";
import { exactPackage, searchSignal } from "../../server/search";

export const GET: APIRoute = async ({ url, request, redirect }) => {
  const q = normalizeQuery(url.searchParams.get("q") || "");
  const params = new URLSearchParams({ q });
  if (q && q.length <= maxQueryLength) {
    try {
      if (await exactPackage(q, searchSignal(request.signal)))
        return redirect(detailUrl("package", q, "last-month"), 303);
    } catch {
      params.set("lookup", "unavailable");
    }
  }
  return redirect(q ? "/search?" + params : "/search", 303);
};
