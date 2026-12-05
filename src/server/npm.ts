import { createCache } from "./cache";
import {
  groupsOf,
  hasReadme,
  packageInfo,
  pageItems,
  pointTotal,
  type Download,
  type Metadata,
  type Period,
} from "../domain/packages";

const registry = process.env.NPMSTATS_REGISTRY || "https://registry.npmjs.org";
export const downloadsApi =
  process.env.NPMSTATS_DOWNLOADS || "https://api.npmjs.org";
export class Missing extends Error {}
async function json<T>(url: string): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (response.status === 404) throw new Missing();
  if (!response.ok) throw new Error("npm returned " + response.status);
  return response.json() as Promise<T>;
}
async function publishedReadme(name: string, version: string, filename = "") {
  const cdn =
    process.env.NPMSTATS_PACKAGE_CDN || "https://cdn.jsdelivr.net/npm";
  const pkg = name.split("/").map(encodeURIComponent).join("/");
  const file = /^readme(?:[.][a-z0-9]+)?$/i.test(filename)
    ? filename
    : "README.md";
  try {
    const response = await fetch(
      cdn +
        "/" +
        pkg +
        "@" +
        encodeURIComponent(version) +
        "/" +
        encodeURIComponent(file),
      { signal: AbortSignal.timeout(5000) },
    );
    if (!response.ok) return;
    const text = await response.text();
    if (hasReadme(text)) return text;
  } catch {
    // The published file is optional. Registry metadata still renders on a CDN outage.
  }
}
const metadata = createCache<ReturnType<typeof packageInfo>>();
const ranges = createCache<Download[]>();
export async function getPackage(name: string, period: Period) {
  const key = encodeURIComponent(name);
  const rangeUrl = downloadsApi + "/downloads/range/" + period + "/" + key;
  const [info, series] = await Promise.all([
    metadata(key, async () => {
      const pack = await json<Metadata>(registry + "/" + key);
      const info = packageInfo(pack);
      if (!info.readme)
        info.readme = await publishedReadme(
          name,
          info.version,
          pack.readmeFilename,
        );
      return info;
    }),
    ranges(
      rangeUrl,
      async () => (await json<{ downloads: Download[] }>(rangeUrl)).downloads,
    ),
  ]);
  return { ...info, series };
}

type SearchResult = { total: number; objects: { package: { name: string } }[] };
const listings = createCache<string[]>();
const counts = createCache<number>();
async function listPackages(name: string) {
  const search = (from: number) => {
    const q = new URLSearchParams({
      text: "maintainer:" + name,
      size: "250",
      from: String(from),
      quality: "0.0",
      maintenance: "0.0",
      popularity: "1.0",
    });
    return json<SearchResult>(registry + "/-/v1/search?" + q);
  };
  const first = await search(0);
  const names = first.objects.map((row) => row.package.name);
  for (let from = 250; from < first.total; from += 250) {
    const next = await search(from);
    names.push(...next.objects.map((row) => row.package.name));
  }
  return names;
}
export async function getUser(name: string, period: Period, page: number) {
  if (!page) throw new Missing();
  const names = await listings(name, () => listPackages(name));
  const packages = pageItems(names, page);
  if (!packages.length) throw new Missing();
  const total = await counts(name + "/" + period, async () => {
    let sum = 0;
    for (const group of groupsOf(
      names.filter((n) => !n.startsWith("@")),
      128,
    )) {
      const url =
        downloadsApi +
        "/downloads/point/" +
        period +
        "/" +
        group.map(encodeURIComponent).join(",");
      try {
        sum += pointTotal(await json<Parameters<typeof pointTotal>[0]>(url));
      } catch (error) {
        if (!(error instanceof Missing)) throw error;
      }
    }
    return sum;
  });
  return {
    packages,
    count: names.length,
    pages: Math.ceil(names.length / 10),
    total,
  };
}
