import type { APIRoute } from "astro";
import {
  getPackageMetadata,
  releaseSelection,
  Missing,
} from "../../server/npm";
import { validName } from "../../domain/packages";
export const GET: APIRoute = async ({ url }) => {
  const name = url.searchParams.get("name") || "",
    version = url.searchParams.get("version");
  if (!validName(name, "package")) return new Response(null, { status: 400 });
  try {
    if (version) {
      const from = url.searchParams.get("from") ?? undefined;
      const graph = await releaseSelection(
        name,
        version,
        url.searchParams.get("pre") === "1",
        from,
      );
      return Response.json(from === undefined ? graph : graph.diff);
    }
    const { getCatalog } = await getPackageMetadata(name);
    return Response.json(getCatalog());
  } catch (e) {
    return new Response(null, { status: e instanceof Missing ? 404 : 502 });
  }
};
