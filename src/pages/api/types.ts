import type { APIRoute } from "astro";
import { cachedMetadata } from "../../server/npm";
import { verifyTypes } from "../../server/type-support";
import { validName } from "../../domain/packages";
export const GET: APIRoute = async ({ url }) => {
  const name = url.searchParams.get("name") || "",
    version = url.searchParams.get("version");
  if (!validName(name, "package") || !version)
    return new Response(null, { status: 400 });
  const m = cachedMetadata(name);
  const result =
    m?.version === version
      ? await verifyTypes(name, version, m.typeManifest)
      : { label: "Unknown" };
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
};
