import { dailySeriesCache } from "./series-cache";
import { retryAfterTime } from "../domain/retry";
import {
  aggregateDays,
  normalizeHistory,
  batches,
  shiftDate,
  type Window,
} from "../domain/statistics";
import type { Download, Period } from "../domain/packages";

const cooldown = new Map<string, number>();
const retryBudgetMs = 45_000;
const coolingDown = Symbol("provider cooldown");
class TemporaryFailure extends Error {}

async function fetchJson(
  url: string,
  host: string,
  signal: AbortSignal,
): Promise<unknown> {
  signal.throwIfAborted();
  // A different request can start a cooldown while this one waits for a slot.
  if ((cooldown.get(host) ?? 0) > Date.now()) return coolingDown;
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 15_000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      const error = "Provider returned " + response.status;
      const after = response.headers.get("Retry-After");
      if (
        response.status === 429 ||
        (response.status === 503 && after !== null)
      ) {
        cooldown.set(
          host,
          Math.max(cooldown.get(host) ?? 0, retryAfterTime(after, Date.now())),
        );
      }
      void response.body?.cancel().catch(() => {});
      if ([408, 429, 500, 502, 503, 504].includes(response.status))
        throw new TemporaryFailure(error);
      throw Error(error);
    }
    return await response.json();
  } catch (error) {
    signal.throwIfAborted();
    if (controller.signal.aborted || error instanceof TypeError)
      throw new TemporaryFailure("Download interrupted");
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

function pause(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
  });
}
// Islands on the same page share public reads and at most two active transfers.
const pending = new Map<
  string,
  { result: Promise<unknown>; controller: AbortController; users: number }
>();
const waiting: (() => void)[] = [];
let running = 0;
async function scheduled(url: string, host: string, signal: AbortSignal) {
  signal.throwIfAborted();
  if (running === 2) {
    await new Promise<void>((resolve, reject) => {
      const next = () => {
        signal.removeEventListener("abort", abort);
        resolve();
      };
      function abort() {
        waiting.splice(waiting.indexOf(next), 1);
        reject(signal.reason);
      }
      waiting.push(next);
      signal.addEventListener("abort", abort, { once: true });
    });
  } else running++;
  try {
    return await fetchJson(url, host, signal);
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

async function readWithRetries(url: string, signal: AbortSignal) {
  const host = new URL(url).host;
  const deadline = Date.now() + retryBudgetMs;
  let failures = 0;
  let retryAt = 0;
  while (true) {
    const resume = Math.max(retryAt, cooldown.get(host) ?? 0);
    if (resume >= deadline)
      throw Error("Provider cooldown exceeds retry window");
    const wait = resume - Date.now();
    if (wait > 0) await pause(wait, signal);
    try {
      const result = await scheduled(url, host, signal);
      if (result !== coolingDown) return result;
    } catch (error) {
      if (!(error instanceof TemporaryFailure) || ++failures >= 3) throw error;
      retryAt = Date.now() + 500 * 2 ** (failures - 1) + Math.random() * 250;
    }
  }
}
export async function readJson<T>(
  url: string,
  signal: AbortSignal,
): Promise<T> {
  signal.throwIfAborted();
  let entry = pending.get(url);
  if (!entry || entry.controller.signal.aborted) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), retryBudgetMs);
    const result = readWithRetries(url, controller.signal).finally(() => {
      clearTimeout(timer);
      if (pending.get(url)?.controller === controller) pending.delete(url);
    });
    entry = { controller, result, users: 0 };
    pending.set(url, entry);
  }
  const shared = entry;
  shared.users++;
  const release = () => {
    if (--shared.users === 0) shared.controller.abort();
  };
  signal.addEventListener("abort", release, { once: true });
  try {
    const data = await shared.result;
    signal.throwIfAborted();
    return data as T;
  } finally {
    signal.removeEventListener("abort", release);
    if (!signal.aborted) release();
  }
}

type Series = Window & { downloads: Download[] };
const observed = dailySeriesCache();
export async function cardHistory(
  api: string,
  name: string,
  period: Period,
  range: Window | undefined,
  signal: AbortSignal,
) {
  const key = api + "/downloads/range/";
  const pkg = encodeURIComponent(name);
  if (!range)
    return normalizeHistory(
      await readJson(key + period + "/" + pkg, signal),
      period,
    );
  const { rows, gaps } = observed.read(key + pkg, range);
  for (const gap of gaps) {
    const result = normalizeHistory(
      await readJson(key + gap.start + ":" + gap.end + "/" + pkg, signal),
      period,
    );
    observed.save(key + pkg, result.series);
    if (
      !rows.length &&
      gaps.length === 1 &&
      gap.start === range.start &&
      gap.end === range.end
    )
      return result;
    rows.push(
      ...result.series.filter(
        (row) => row.day >= gap.start && row.day <= gap.end,
      ),
    );
  }
  return normalizeHistory({ ...range, downloads: rows }, period);
}
export async function history(
  api: string,
  names: string[],
  range: Window,
  signal: AbortSignal,
) {
  const days: Download[] = [];
  for (let start = range.start; start <= range.end;) {
    const end = [range.end, shiftDate(start, 364)].sort()[0];
    const groups = batches(names);
    const series: Download[][] = [];
    for (let i = 0; i < groups.length; i += 2) {
      await Promise.all(
        groups.slice(i, i + 2).map(async (group) => {
          const url =
            api +
            "/downloads/range/" +
            start +
            ":" +
            end +
            "/" +
            group.map(encodeURIComponent).join(",");
          const result = await readJson<Series | Record<string, Series | null>>(
            url,
            signal,
          );
          for (const name of group) {
            const row =
              group.length === 1
                ? (result as Series)
                : (result as Record<string, Series | null>)[name];
            if (row && !Array.isArray(row.downloads))
              throw Error("Invalid download history");
            series.push(row?.downloads ?? []);
            if (row && row.start && row.end) {
              const normalized = normalizeHistory(row, "last-year");
              observed.save(
                api + "/downloads/range/" + encodeURIComponent(name),
                normalized.series,
              );
            }
          }
        }),
      );
    }
    days.push(...aggregateDays(series, { start, end }));
    start = shiftDate(end, 1);
  }
  return days;
}
