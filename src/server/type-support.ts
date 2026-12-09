import { createCache } from "./cache";
import { boundedText } from "./response-body";
import { fetchProvider } from "./provider-fetch";
import { communityName, type TypeManifest } from "../domain/type-evidence";
type Evidence = { label: string; community?: string; version?: string };
const cached = createCache<Evidence>({
  ttl: (v) =>
    v.label === "Unknown"
      ? 60_000
      : v.label === "No declarations found"
        ? 5 * 60_000
        : v.community
          ? 2 * 3_600_000
          : 24 * 3_600_000,
  staleFor: 0,
});
async function limitedJson(url: string, limit: number) {
  const res = await fetchProvider(url, { signal: AbortSignal.timeout(4000) });
  if (res.status === 404) {
    await res.body?.cancel();
    return null;
  }
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    throw Error("Metadata unavailable");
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
          label = (await import("../domain/type-files")).bundledTypes(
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
