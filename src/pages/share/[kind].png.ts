import type { APIRoute } from "astro";
import { periods, validName, periodOf } from "../../domain/packages";
import { Missing } from "../../server/npm";
import { shareImage } from "../../server/share-image";

export const GET: APIRoute = async ({ params, url }) => {
  const kind = params.kind,
    name = url.searchParams.get("name") ?? "",
    period = url.searchParams.get("period");
  if (
    (kind !== "user" && kind !== "package") ||
    name.length > 214 ||
    !validName(name, kind) ||
    (period !== null && !Object.hasOwn(periods, period))
  )
    return new Response(null, { status: 404 });
  try {
    const bytes = await shareImage(kind, name, periodOf(period));
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=600, stale-while-revalidate=3600",
      },
    });
  } catch (error) {
    return new Response(null, {
      status: error instanceof Missing ? 404 : 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
};
