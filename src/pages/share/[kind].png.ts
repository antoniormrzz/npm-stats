import type { APIRoute } from "astro";
import { periods, validName, periodOf } from "../../domain/packages";
import { Missing } from "../../server/npm";
import { compareShareImage, shareImage } from "../../server/share-image";

const compareKeys = ["a", "b", "c", "d", "e"];

export const GET: APIRoute = async ({ params, url }) => {
  const kind = params.kind,
    period = url.searchParams.get("period");
  if (period !== null && !Object.hasOwn(periods, period))
    return new Response(null, { status: 404 });

  if (kind === "compare") {
    const mode = url.searchParams.get("mode");
    if (mode !== null && mode !== "growth" && mode !== "downloads")
      return new Response(null, { status: 404 });
    const names = compareKeys
      .map((k) => url.searchParams.get(k)?.trim() ?? "")
      .filter(Boolean);
    if (
      names.length < 2 ||
      new Set(names).size !== names.length ||
      names.some((n) => n.length > 214 || !validName(n, "package"))
    )
      return new Response(null, { status: 404 });
    try {
      const bytes = await compareShareImage(
        names,
        periodOf(period),
        mode === "growth",
      );
      return new Response(new Uint8Array(bytes), {
        headers: { "Content-Type": "image/png" },
      });
    } catch {
      return new Response(null, {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      });
    }
  }

  const name = url.searchParams.get("name") ?? "";
  if (
    (kind !== "user" && kind !== "package") ||
    name.length > 214 ||
    !validName(name, kind)
  )
    return new Response(null, { status: 404 });
  try {
    const bytes = await shareImage(kind, name, periodOf(period));
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "image/png",
      },
    });
  } catch (error) {
    return new Response(null, {
      status: error instanceof Missing ? 404 : 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
};
