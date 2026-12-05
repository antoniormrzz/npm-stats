import { retryAfterTime } from "../domain/retry";
import { createCache } from "./cache";
import {
  hasReadme,
  packageInfo,
  pageItems,
  type Metadata,
  type Period,
} from "../domain/packages";

import {
  batches,
  rankDownloads,
  normalizeHistory,
  validWindow,
  type Point,
  type Ranked,
  type Window,
} from "../domain/statistics";

const registry = process.env.NPMSTATS_REGISTRY || "https://registry.npmjs.org";
export const downloadsApi =
  process.env.NPMSTATS_DOWNLOADS || "https://api.npmjs.org";
export class Missing extends Error {}
const retryAfter = new Map<string, number>();
const timeoutMs = Number(process.env.NPMSTATS_TIMEOUT_MS) || 15_000;
class TemporaryFailure extends Error {}
async function json<T>(url: string, timeout = timeoutMs): Promise<T> {
  const origin = new URL(url).origin;
  if ((retryAfter.get(origin) ?? 0) > Date.now())
    throw new Error("Upstream rate limit");
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (
    response.status === 429 ||
    (response.status === 503 && response.headers.has("Retry-After"))
  ) {
    retryAfter.set(
      origin,
      retryAfterTime(response.headers.get("Retry-After"), Date.now()),
    );
  }
  if (response.status === 404) throw new Missing();
  if (response.status >= 500)
    throw new TemporaryFailure("npm returned " + response.status);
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
const metadata = createCache<ReturnType<typeof packageInfo>>({
  invalidateOn: (error) => error instanceof Missing,
});
const ranges = createCache<ReturnType<typeof normalizeHistory>>();
export async function getPackage(name: string, period: Period) {
  const key = encodeURIComponent(name);
  const rangeUrl = downloadsApi + "/downloads/range/" + period + "/" + key;
  const [info, history] = await Promise.all([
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
    ranges(rangeUrl, async () =>
      normalizeHistory(await json(rangeUrl), period),
    ).catch(() => undefined),
  ]);
  return { ...info, history };
}

type SearchResult = { total: number; objects: { package: { name: string } }[] };
const listings = createCache<string[]>();
type Snapshot = { ranked: Ranked[]; range?: Window; total: number };
const counts = createCache<Snapshot>();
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
  return [...new Set(names)];
}
// Give a failed group one retry inside the original request deadline.
async function pointGroup(url: string) {
  type Result = Point | Record<string, Point | null>;
  const deadline = Date.now() + timeoutMs;
  try {
    return await json<Result>(url);
  } catch (error) {
    const remaining = deadline - Date.now();
    if (
      !(error instanceof TemporaryFailure || error instanceof TypeError) ||
      remaining <= 0
    )
      throw error;
    return json<Result>(url, remaining);
  }
}

async function snapshot(names: string[], period: Period): Promise<Snapshot> {
  const ranked: Ranked[] = [];
  let range: Window | undefined;
  const groups = batches(names);
  // Run at most two bulk requests at once. A failed wave stops further work.
  for (let i = 0; i < groups.length; i += 2) {
    await Promise.all(
      groups.slice(i, i + 2).map(async (group) => {
        let payload: Point | Record<string, Point | null>;
        try {
          payload = await pointGroup(
            downloadsApi +
              "/downloads/point/" +
              period +
              "/" +
              group.map(encodeURIComponent).join(","),
          );
        } catch (error) {
          if (error instanceof Missing && group.length === 1) return;
          throw error;
        }
        for (const name of group) {
          const row =
            group.length === 1
              ? (payload as Point)
              : (payload as Record<string, Point | null>)[name];
          if (row === null) continue;
          if (
            !row ||
            !Number.isSafeInteger(row.downloads) ||
            row.downloads < 0 ||
            !validWindow(row.start, row.end, period)
          )
            throw Error("Invalid npm point response");
          if (range && (range.start !== row.start || range.end !== row.end))
            throw Error("Inconsistent npm dates");
          range = { start: row.start, end: row.end };
          ranked.push({ name, downloads: row.downloads });
        }
      }),
    );
  }
  return {
    ranked: rankDownloads(ranked),
    range,
    total: ranked.reduce((s, r) => s + r.downloads, 0),
  };
}

export async function getUser(name: string, period: Period, page: number) {
  if (!page) throw new Missing();
  const names = await listings(name, () => listPackages(name));
  const packages = pageItems(names, page);
  if (!packages.length) throw new Missing();
  const eligible = names.filter((n) => !n.startsWith("@"));
  // A changed package listing invalidates the snapshot independently of its TTL.
  const stats = await counts(JSON.stringify([name, period, eligible]), () =>
    snapshot(eligible, period),
  ).catch(() => undefined);
  return {
    packages,
    names,
    count: names.length,
    pages: Math.ceil(names.length / 10),
    stats,
    scoped: names.length - eligible.length,
    unknown: eligible.length - (stats?.ranked.length ?? 0),
  };
}
