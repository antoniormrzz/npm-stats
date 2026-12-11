import { createCache } from "./cache.ts";
import { boundedText } from "./response-body.ts";
import { Missing, registryResponse } from "./npm.ts";
import {
  communityName,
  declaresTypes,
  type TypeManifest,
} from "../domain/type-evidence.ts";
type Evidence = { label: string; community?: string; version?: string };
const cached = createCache<Evidence>({
  ttl: (v) =>
    v.label === "Unknown"
      ? 60_000
      : v.label === "No declarations found"
        ? 6 * 3_600_000
        : v.community
          ? 24 * 3_600_000
          : 48 * 3_600_000,
  staleFor: 0,
});
async function limitedJson(url: string, limit: number) {
  let res: Response;
  try {
    res = await registryResponse(url, { signal: AbortSignal.timeout(4000) });
  } catch (error) {
    if (error instanceof Missing) return null;
    throw error;
  }
  return JSON.parse(await boundedText(res, limit));
}
export async function verifyTypes(
  name: string,
  version: string,
  knownManifest?: TypeManifest,
): Promise<Evidence> {
  return cached(name + "@" + version, async () => {
    try {
      const registry =
        process.env.NPMSTATS_REGISTRY || "https://registry.npmjs.org";
      // An HTML cache hit or another isolate may never have loaded the overview.
      const manifest =
        knownManifest ??
        (await limitedJson(
          registry +
            "/" +
            encodeURIComponent(name) +
            "/" +
            encodeURIComponent(version),
          512 * 1024,
        ));
      if (
        !knownManifest &&
        (manifest?.name !== name || manifest?.version !== version)
      )
        return { label: "Unknown" };
      if (manifest && declaresTypes(manifest))
        return { label: "Bundled types" };
      const origin = process.env.NPMSTATS_FILE_INDEX || "https://unpkg.com";
      const pkg = name.split("/").map(encodeURIComponent).join("/");
      let label = "Unknown";
      try {
        const listing = await limitedJson(
          origin + "/" + pkg + "@" + encodeURIComponent(version) + "/?meta",
          512 * 1024,
        );
        if (
          Array.isArray(listing?.files) &&
          listing.files.length <= 10000 &&
          listing.files.every(
            (f: { path?: unknown }) =>
              typeof f?.path === "string" && f.path.startsWith("/"),
          )
        )
          label = (await import("../domain/type-files.ts")).bundledTypes(
            name,
            manifest,
            listing.files.map((f: { path: string }) => f.path),
          );
      } catch {
        /* Community evidence is still available independently. */
      }
      if (label === "Bundled types" || label === "Types for some entry points")
        return { label };
      if (!name.startsWith("@types/")) {
        const community = communityName(name);
        const record = await limitedJson(
          registry + "/" + encodeURIComponent(community) + "/latest",
          256 * 1024,
        );
        if (
          record &&
          !record.deprecated &&
          !/\bstub\b/i.test(record.description || "") &&
          record.name === community &&
          typeof record.version === "string"
        )
          return {
            label: "Community types",
            community,
            version: record.version,
          };
      }
      return { label };
    } catch {
      return { label: "Unknown" };
    }
  });
}
