import { retryAfterTime } from "../domain/retry";
import { setTimeout as delay } from "node:timers/promises";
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
class RateLimit extends TemporaryFailure {}
async function json<T>(url: string, timeout = timeoutMs): Promise<T> {
  const origin = new URL(url).origin;
  if ((retryAfter.get(origin) ?? 0) > Date.now())
    throw new RateLimit("Upstream rate limit");
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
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
    if (!(error instanceof TemporaryFailure || error instanceof TypeError))
      throw error;
    if (error instanceof RateLimit) {
      const retryAt = retryAfter.get(new URL(url).origin) ?? 0;
      // npm sometimes sends Retry-After: 0. Give the limited group a short pause.
      const wait = Math.max(500, retryAt - Date.now());
      if (Date.now() + wait >= deadline) throw error;
      await delay(wait);
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw error;
    return json<Result>(url, remaining);
  }
}

type MeasuredGroup = { range?: Window; rows: Ranked[] };
async function measureGroup(
  names: string[],
  period: Period,
): Promise<MeasuredGroup> {
  const url =
    downloadsApi +
    "/downloads/point/" +
    period +
    "/" +
    names.map(encodeURIComponent).join(",");
  let payload;
  try {
    payload = await pointGroup(url);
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
  names: string[],
  period: Period,
): Promise<Snapshot> {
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
  const remaining = batches(names)
    .map((group, index) => ({ group, index }))
    .filter(({ index }) => !measured.has(index));
  for (let i = 0; i < remaining.length; i += 2) {
    const wave = await Promise.allSettled(
      remaining.slice(i, i + 2).map(async ({ group, index }) => {
        measured.set(index, await measureGroup(group, period));
      }),
    );
    const failure = wave.find((result) => result.status === "rejected");
    if (failure?.status === "rejected") {
      if (measured.size && failure.reason instanceof TemporaryFailure) {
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

export async function getUser(name: string, period: Period, page: number) {
  if (!page) throw new Missing();
  const names = await listings(name, () => listPackages(name));
  const packages = pageItems(names, page);
  if (!packages.length) throw new Missing();
  const eligible = names.filter((n) => !n.startsWith("@"));
  // A changed package listing invalidates the snapshot independently of its TTL.
  const key = JSON.stringify([name, period, eligible]);
  const stats = await counts(key, () => snapshot(key, eligible, period)).catch(
    () => undefined,
  );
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
