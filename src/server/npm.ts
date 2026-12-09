import { monthlyPortfolio } from "../domain/reach";
import { maintainerCredit, type Listing } from "../domain/listings";
import {
  releaseCatalog,
  releaseIndex,
  type Catalog,
  prerelease,
  declarations,
  releasePair,
  releaseGraph,
  type Release,
  type ReleaseGraph,
  type Snapshot as ReleaseSnapshot,
} from "../domain/releases";
import { retryAfterTime } from "../domain/retry";
import { createHash } from "node:crypto";
import { sharedPortfolio } from "./portfolio-cache";
import { limitFreshness } from "./freshness";
import { fetchProvider } from "./provider-fetch";
import { BodyLimit, boundedText } from "./response-body";
import { createCache } from "./cache";
import {
  hasReadme,
  packageInfo,
  validName,
  type Metadata,
  type Manifest,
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

export const registry =
  process.env.NPMSTATS_REGISTRY || "https://registry.npmjs.org";
export const downloadsApi =
  process.env.NPMSTATS_DOWNLOADS || "https://api.npmjs.org";
export class Missing extends Error {}
const retryAfter = new Map<string, number>();
const timeoutMs = Number(process.env.NPMSTATS_TIMEOUT_MS) || 15_000;
class TemporaryFailure extends Error {}
class RateLimit extends TemporaryFailure {}
export async function registryResponse(url: string, init: RequestInit) {
  const origin = new URL(url).origin;
  if ((retryAfter.get(origin) ?? 0) > Date.now())
    throw new RateLimit("Upstream rate limit");
  const response = await fetchProvider(url, init);
  if (!response.ok) await response.body?.cancel();
  if (
    response.status === 429 ||
    (response.status === 503 && response.headers.has("Retry-After"))
  ) {
    retryAfter.set(
      origin,
      Math.max(
        retryAfter.get(origin) ?? 0,
        retryAfterTime(response.headers.get("Retry-After"), Date.now()),
      ),
    );
    throw new RateLimit("Upstream rate limit");
  }
  if (response.status === 404) throw new Missing();
  if (response.status >= 500)
    throw new TemporaryFailure("npm returned " + response.status);
  if (!response.ok) throw new Error("npm returned " + response.status);
  return response;
}
async function json<T>(
  url: string,
  timeout = timeoutMs,
  max = 4 * 1024 * 1024,
  headers?: HeadersInit,
): Promise<T> {
  const response = await registryResponse(url, {
    headers,
    signal: AbortSignal.timeout(timeout),
  });
  return JSON.parse(await boundedText(response, max));
}
const readmeFiles = createCache<string | null>({
  ttl: (value) => (value === null ? 30_000 : 86_400_000),
  staleFor: 0,
  bytes: { max: 2 * 1024 * 1024, size: (text) => 2 * (text?.length ?? 0) },
});
async function publishedReadme(name: string, version: string, filename = "") {
  const cdn =
    process.env.NPMSTATS_PACKAGE_CDN || "https://cdn.jsdelivr.net/npm";
  // jsDelivr requires the literal @scope/package separator.
  const pkg = name.startsWith("@")
    ? "@" + name.slice(1).split("/").map(encodeURIComponent).join("/")
    : encodeURIComponent(name);
  const file = /^readme(?:[.][a-z0-9]+)?$/i.test(filename)
    ? filename
    : "README.md";
  const url =
    cdn +
    "/" +
    pkg +
    "@" +
    encodeURIComponent(version) +
    "/" +
    encodeURIComponent(file);
  try {
    return (
      (await readmeFiles(url, async () => {
        const response = await registryResponse(url, {
          signal: AbortSignal.timeout(5000),
        }).catch((error) => {
          if (error instanceof Missing) return null;
          throw error;
        });
        if (!response) return null;
        const text = await boundedText(response, 1024 * 1024);
        return hasReadme(text) ? text : null;
      })) ?? undefined
    );
  } catch {
    limitFreshness(0);
    return undefined;
  }
}

// Retain the fields used by the timeline, dropping tarball metadata, scripts and
// historical READMEs. The page needs the current graph without opening the timeline.
function lazyCatalog(input: Metadata, index: Release[]) {
  let projected: Metadata | undefined = input;
  let built: Catalog;
  return () => {
    if (projected) {
      built = releaseCatalog(projected, undefined, index);
      projected = undefined;
    }
    return built;
  };
}
function packageSummary(pack: Metadata) {
  const info = packageInfo(pack);
  const index = releaseIndex(pack);
  const current = declarations(pack.versions[info.version]);
  const versions: Metadata["versions"] = Object.create(null);
  let bytes = index.length * 160;
  let getCatalog: () => Catalog;
  let initialGraph: ReleaseGraph | undefined;
  for (const r of index) {
    const {
      dependencies,
      optionalDependencies,
      peerDependencies,
      peerDependenciesMeta,
    } = pack.versions[r.version];
    const projection = {
      dependencies,
      optionalDependencies,
      peerDependencies,
      peerDependenciesMeta,
    };
    bytes += 128 + JSON.stringify(projection).length * 2;
    if (bytes > 512 * 1024) break;
    versions[r.version] = projection;
  }
  if (bytes <= 512 * 1024) {
    getCatalog = lazyCatalog({ versions, "dist-tags": {} }, index);
  } else {
    // Extremely repetitive archives can still fit the browser's deduplicated budget.
    const catalog = releaseCatalog(pack, undefined, index);
    getCatalog = () => catalog;
    bytes = 2 * JSON.stringify(catalog).length;
    if (!catalog.snapshots) {
      const { selected, previous } = releasePair(
        index,
        info.version,
        prerelease(info.version),
      );
      initialGraph = releaseGraph(
        selected,
        current,
        previous,
        previous && declarations(pack.versions[previous.version]),
      );
    }
  }
  return {
    ...info,
    getCatalog,
    releaseCount: index.length,
    current,
    initialGraph,
    retainedBytes:
      bytes +
      2 *
        JSON.stringify({ ...info, readme: undefined, current, initialGraph })
          .length,
  };
}

const metadata = createCache<ReturnType<typeof packageSummary>>({
  ttl: 300_000,
  staleFor: 0,
  negativeFor: 30_000,
  bytes: {
    max: 8 * 1024 * 1024,
    size: (v) => v.retainedBytes + 2 * (v.readme?.length ?? 0),
  },
  invalidateOn: (error) => error instanceof Missing,
});
export const cachedMetadata = (name: string) =>
  metadata.peek(encodeURIComponent(name));
const periodTtl = (period: string) =>
  period === "last-day" || period === "last-week" ? 3_600_000 : 7_200_000;
const ranges = createCache<ReturnType<typeof normalizeHistory>>({
  ttl: (_, url) => periodTtl(new URL(url).pathname.split("/")[3]),
  bytes: { max: 4 * 1024 * 1024, size: (h) => 128 + h.series.length * 96 },
});
export function getPackageMetadata(name: string) {
  const key = encodeURIComponent(name);
  return metadata(key, async () => {
    const url = registry + "/" + key;
    let pack: Metadata;
    try {
      pack = await json<Metadata>(url, timeoutMs, 16 * 1024 * 1024);
    } catch (error) {
      if (!(error instanceof BodyLimit)) throw error;
      let compact: Metadata | undefined;
      try {
        compact = await json<Metadata>(url, timeoutMs, 16 * 1024 * 1024, {
          Accept: "application/vnd.npm.install-v1+json",
        });
      } catch (error) {
        if (!(error instanceof BodyLimit)) throw error;
      }
      const tag =
        compact?.["dist-tags"].latest ||
        compact?.["dist-tags"].beta ||
        "latest";
      const manifest = await json<Manifest & { version: string; name: string }>(
        url + "/" + encodeURIComponent(tag),
      );
      if (
        manifest.name !== name ||
        (tag !== "latest" && manifest.version !== tag) ||
        !manifest.version
      )
        throw Error("Invalid selected manifest");
      pack = compact ?? {
        "dist-tags": { latest: manifest.version },
        versions: Object.create(null),
      };
      pack.versions[manifest.version] = manifest;
    }
    const info = packageSummary(pack);
    if (info.readme && Buffer.byteLength(info.readme) > 1024 * 1024)
      info.readme = undefined;
    else if (!info.readme)
      info.readme = await publishedReadme(
        name,
        info.version,
        pack.readmeFilename,
      );
    return info;
  });
}
export function getDownloads(name: string, period: Period) {
  const url =
    downloadsApi +
    "/downloads/range/" +
    period +
    "/" +
    encodeURIComponent(name);
  return ranges(url, async () => normalizeHistory(await json(url), period));
}
const versions = createCache<string>({
  ttl: 300_000,
  staleFor: 0,
  negativeFor: 30_000,
  invalidateOn: (error) => error instanceof Missing,
});
export async function getPreviewVersion(name: string) {
  const key = encodeURIComponent(name);
  if (metadata.confirmedMissing(key)) throw new Missing();
  const known = metadata.peek(key);
  if (known) return known.version;
  return versions(key, async () => {
    const tags = await json<Record<string, string>>(
      registry + "/-/package/" + key + "/dist-tags",
      timeoutMs,
      256 * 1024,
    );
    const version = tags.latest || tags.beta;
    if (typeof version !== "string" || !version)
      throw Error("Missing published version");
    return version;
  });
}
export async function getPackage(name: string, period: Period) {
  if (metadata.confirmedMissing(encodeURIComponent(name))) throw new Missing();
  const [info, history] = await Promise.all([
    getPackageMetadata(name),
    getDownloads(name, period).catch(() => {
      limitFreshness(0);
      return undefined;
    }),
  ]);
  return { ...info, history };
}

type SearchResult = {
  total: number;
  objects: {
    package: Listing & { maintainers?: { username: string; email?: string }[] };
    downloads?: { monthly?: number };
  }[];
};
type Portfolio = Awaited<ReturnType<typeof listPackages>>;
const listingTtl = (v: Portfolio) => (v.entries.length ? 300_000 : 30_000);
const listings = createCache<Awaited<ReturnType<typeof portfolio>>>({
  ttl: listingTtl,
  staleFor: 0,
  bytes: {
    max: 4 * 1024 * 1024,
    size: (v) =>
      v.entries.reduce(
        (n, e) =>
          n +
          144 +
          2 *
            (e.name.length + (e.version?.length ?? 0) + (e.date?.length ?? 0)),
        0,
      ),
  },
});
type Snapshot = { ranked: Ranked[]; range?: Window; total: number };
const counts = createCache<Snapshot>({
  ttl: (_, key) => periodTtl(key.split("|", 1)[0]),
  bytes: {
    max: 4 * 1024 * 1024,
    size: (v) => v.ranked.reduce((n, r) => n + 96 + 2 * r.name.length, 0),
  },
});
async function listPackages(name: string) {
  const deadline = Date.now() + timeoutMs;
  const search = (from: number) => {
    const q = new URLSearchParams({
      text: "maintainer:" + name,
      size: "250",
      from: String(from),
      quality: "0.0",
      maintenance: "0.0",
      popularity: "1.0",
    });
    const remaining = deadline - Date.now();
    if (remaining <= 0)
      throw new TemporaryFailure("Maintainer listing timed out");
    return json<SearchResult>(registry + "/-/v1/search?" + q, remaining);
  };
  const first = await search(0);
  const entries = new Map<string, Listing>();
  const monthly = new Map<string, number | undefined>();
  let creditSource:
    | { pkg: string; version: string; email: string; downloads: number }
    | undefined;
  function collect(result: SearchResult) {
    if (
      !Number.isSafeInteger(result.total) ||
      result.total < 0 ||
      result.total > 10_000 ||
      !Array.isArray(result.objects) ||
      result.objects.length > 250
    )
      throw Error("Invalid maintainer listing");
    for (const { package: p, downloads } of result.objects) {
      if (!validName(p.name, "package"))
        throw Error("Invalid package in maintainer listing");
      entries.set(p.name, { name: p.name, date: p.date, version: p.version });
      monthly.set(p.name, downloads?.monthly);
      const score = downloads?.monthly ?? 0;
      if (
        p.version &&
        (!creditSource || score > creditSource.downloads)
      ) {
        const account = p.maintainers?.find((m) => m.username === name);
        if (typeof account?.email === "string" && account.email.trim())
          creditSource = {
            pkg: p.name,
            version: p.version,
            email: account.email,
            downloads: score,
          };
      }
    }
  }
  collect(first);
  for (let from = 250; from < first.total; from += 250) {
    const batch = await search(from);
    const before = entries.size;
    collect(batch);
    if (entries.size === before)
      throw Error("Maintainer listing stopped advancing");
  }
  return {
    entries: [...entries.values()],
    monthlyDownloads: monthlyPortfolio(monthly, first.total),
    creditSource,
  };
}
const fingerprint = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const portfolioNamespace = fingerprint(
  JSON.stringify([registry, downloadsApi]),
);
async function portfolio(name: string) {
  const result = await sharedPortfolio(
    "/list/" + portfolioNamespace + "/" + encodeURIComponent(name),
    listingTtl,
    () => listPackages(name),
  );
  const eligible = result.entries
    .map((row) => row.name)
    .filter((name) => !name.startsWith("@"));
  return {
    ...result,
    eligibleCount: eligible.length,
    groups: batches(eligible),
    // A completed total survives reordering. Interrupted batches are identified
    // by index, so resuming those requires the original npm listing order.
    membership: fingerprint(JSON.stringify(eligible.toSorted())),
    batchOrder: fingerprint(JSON.stringify(eligible)),
  };
}
function retryablePointFailure(error: unknown) {
  return (
    error instanceof TemporaryFailure ||
    error instanceof TypeError ||
    (error instanceof Error && error.name === "TimeoutError")
  );
}

async function pointGroup(url: string, deadline: number) {
  type Result = Point | Record<string, Point | null>;
  for (let attempt = 1; ; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0)
      throw new TemporaryFailure("Download snapshot timed out");
    // Leave time for a second fetch if the first connection stalls.
    const reserve =
      attempt === 1 ? Math.min(2000, Math.floor(remaining / 2)) : 0;
    try {
      return await json<Result>(url, remaining - reserve);
    } catch (error) {
      if (attempt === 3 || !retryablePointFailure(error)) throw error;
      let wait = 100 * attempt;
      if (error instanceof RateLimit) {
        const retryAt = retryAfter.get(new URL(url).origin) ?? 0;
        wait = Math.max(500, retryAt - Date.now());
      }
      if (Date.now() + wait >= deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

type MeasuredGroup = { range?: Window; rows: Ranked[] };
async function measureGroup(
  names: string[],
  period: Period,
  deadline: number,
): Promise<MeasuredGroup> {
  const url =
    downloadsApi +
    "/downloads/point/" +
    period +
    "/" +
    names.map(encodeURIComponent).join(",");
  let payload;
  try {
    payload = await pointGroup(url, deadline);
  } catch (error) {
    if (error instanceof Missing && names.length === 1) return { rows: [] };
    throw error;
  }
  const rows: Ranked[] = [];
  let range: Window | undefined;
  for (const name of names) {
    const point =
      names.length === 1
        ? (payload as Point)
        : (payload as Record<string, Point | null>)[name];
    if (point === null) continue;
    if (
      !point ||
      !Number.isSafeInteger(point.downloads) ||
      point.downloads < 0 ||
      !validWindow(point.start, point.end, period)
    )
      throw Error("Invalid npm point response");
    if (range && (range.start !== point.start || range.end !== point.end))
      throw Error("Inconsistent npm dates");
    range = { start: point.start, end: point.end };
    rows.push({ name, downloads: point.downloads });
  }
  return { range, rows };
}

// Keep only interrupted snapshots. A retry can finish the missing groups without
// spending npm's request quota on groups it has already measured.
const interrupted = new Map<
  string,
  { expires: number; measured: Map<number, MeasuredGroup> }
>();
async function snapshot(
  key: string,
  groups: string[][],
  period: Period,
): Promise<Snapshot> {
  const deadline = Date.now() + timeoutMs;
  const saved = interrupted.get(key);
  interrupted.delete(key);
  const progress =
    saved && saved.expires > Date.now()
      ? saved
      : {
          expires: Date.now() + 120_000,
          measured: new Map<number, MeasuredGroup>(),
        };
  const { measured } = progress;
  const remaining = groups
    .map((group, index) => ({ group, index }))
    .filter(({ index }) => !measured.has(index));
  for (let i = 0; i < remaining.length; i += 2) {
    const wave = await Promise.allSettled(
      remaining.slice(i, i + 2).map(async ({ group, index }) => {
        measured.set(index, await measureGroup(group, period, deadline));
      }),
    );
    const failure = wave.find((result) => result.status === "rejected");
    if (failure?.status === "rejected") {
      // Cap saved retry progress even for unusually long names or huge portfolios.
      const retained =
        2 * key.length +
        [...measured.values()].reduce(
          (n, g) =>
            n + g.rows.reduce((size, r) => size + 96 + 2 * r.name.length, 0),
          0,
        );
      if (
        measured.size &&
        retained <= 128 * 1024 &&
        retryablePointFailure(failure.reason)
      ) {
        interrupted.set(key, progress);
        if (interrupted.size > 16)
          interrupted.delete(interrupted.keys().next().value!);
      }
      throw failure.reason;
    }
  }
  const ranked: Ranked[] = [];
  let range: Window | undefined;
  for (const group of measured.values()) {
    if (!group.range) continue;
    if (
      range &&
      (range.start !== group.range.start || range.end !== group.range.end)
    )
      throw Error("Inconsistent npm dates");
    range = group.range;
    ranked.push(...group.rows);
  }
  return {
    ranked: rankDownloads(ranked),
    range,
    total: ranked.reduce((s, r) => s + r.downloads, 0),
  };
}

// One pinned manifest can supply a credit for multiple readers and periods.
const releaseAuthors = createCache<Manifest["author"] | null>({
  bytes: { max: 256 * 1024, size: (v) => 2 * JSON.stringify(v).length },
  ttl: (value) => (value === null ? 30_000 : 86_400_000),
  staleFor: 0,
});
async function displayName(
  handle: string,
  source: Awaited<ReturnType<typeof listPackages>>["creditSource"],
) {
  if (!source) return;
  const url =
    registry +
    "/" +
    encodeURIComponent(source.pkg) +
    "/" +
    encodeURIComponent(source.version);
  const author = await releaseAuthors(url, () =>
    json<Manifest>(url, 1200)
      .then((manifest) => manifest.author ?? null)
      .catch((error) => {
        if (error instanceof Missing) return null;
        throw error;
      }),
  );
  return maintainerCredit(handle, source.email, author ?? undefined);
}
export async function getUser(
  name: string,
  period: Period,
  page: number,
  { includeDisplayName = false } = {},
) {
  if (!Number.isSafeInteger(page) || page < 1) throw new Missing();
  const {
    entries,
    monthlyDownloads,
    creditSource,
    groups,
    eligibleCount,
    membership,
    batchOrder,
  } = await listings(name, () => portfolio(name));
  const pages = Math.ceil(entries.length / 10);
  if (page > pages) throw new Missing();
  const key = period + "|" + membership;
  const [stats, credit] = await Promise.all([
    counts(key, () => {
      const load = () => snapshot(period + "|" + batchOrder, groups, period);
      return groups.length > 1
        ? sharedPortfolio(
            "/counts/" + portfolioNamespace + "/" + period + "/" + membership,
            () => periodTtl(period),
            load,
          )
        : load();
    }).catch(() => undefined),
    includeDisplayName
      ? displayName(name, creditSource).catch(() => undefined)
      : undefined,
  ]);
  return {
    entries,
    monthlyDownloads,
    displayName: credit,
    count: entries.length,
    pages,
    stats,
    scoped: entries.length - eligibleCount,
    unknown: eligibleCount - (stats?.ranked.length ?? 0),
  };
}

const oldReleases = createCache<ReleaseSnapshot>({
  ttl: 86_400_000,
  staleFor: 0,
  bytes: { max: 2 * 1024 * 1024, size: (v) => JSON.stringify(v).length * 2 },
});
export async function releaseSelection(
  name: string,
  version: string,
  includePre: boolean,
  from?: string,
) {
  const info = await getPackageMetadata(name),
    catalog = info.getCatalog();
  const { selected, previous: adjacent } = releasePair(
    catalog.releases,
    version,
    includePre,
  );
  const previous =
    from === undefined
      ? adjacent
      : catalog.releases.find((r) => r.version === from);
  if (!selected || (from !== undefined && !previous)) throw new Missing();
  async function load(r: Release) {
    if (r.version === info.version) return info.current;
    if (catalog.snapshots) return catalog.snapshots[r.snapshot];
    return oldReleases(name + "@" + r.version, async () =>
      declarations(
        await json<Manifest>(
          registry +
            "/" +
            encodeURIComponent(name) +
            "/" +
            encodeURIComponent(r.version),
        ),
      ),
    );
  }
  const [current, prior] = await Promise.all([
    load(selected),
    previous
      ? from === undefined
        ? load(previous).catch(() => undefined)
        : load(previous)
      : undefined,
  ]);
  return releaseGraph(selected, current, previous, prior);
}
