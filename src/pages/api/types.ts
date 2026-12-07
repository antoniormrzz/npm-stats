import type { APIRoute } from "astro";
import { cachedMetadata } from "../../server/npm";
import { verifyTypes } from "../../server/type-support";
import { validName } from "../../domain/packages";
export const GET: APIRoute = async ({ url }) => {
  const name = url.searchParams.get("name") || "",
    version = url.searchParams.get("version");
  if (
    name.length > 214 ||
    !validName(name, "package") ||
    !version ||
    version.length > 256 ||
    !/^[\w+-][\w.+-]*$/.test(version)
  )
    return new Response(null, { status: 400 });
  const m = cachedMetadata(name);
  const result = await verifyTypes(
    name,
    version,
    m?.version === version ? m.typeManifest : undefined,
  );
  return Response.json(
    result,
    result.label === "Unknown"
      ? { headers: { "Cache-Control": "no-store" } }
      : undefined,
  );
};
