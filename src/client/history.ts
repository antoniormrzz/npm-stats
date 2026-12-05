import {
  aggregateDays,
  batches,
  shiftDate,
  type Window,
} from "../domain/statistics";
import type { Download } from "../domain/packages";

const cooldown = new Map<string, number>();
async function fetchJson(url: string, signal: AbortSignal): Promise<unknown> {
  const host = new URL(url).host;
  if ((cooldown.get(host) ?? 0) > Date.now())
    throw Error("Provider rate limit");
  signal.throwIfAborted();
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 15000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (response.status === 429) {
      const raw = response.headers.get("Retry-After") ?? "30";
      cooldown.set(
        host,
        /^\d+$/.test(raw)
          ? Date.now() + Number(raw) * 1000
          : Date.parse(raw) || Date.now() + 30000,
      );
    }
    if (!response.ok) throw Error("Provider returned " + response.status);
    return await response.json();
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}
// Islands on the same page share public reads and at most two active transfers.
const pending = new Map<
  string,
  { result: Promise<unknown>; controller: AbortController; users: number }
>();
const waiting: (() => void)[] = [];
let running = 0;
async function scheduled(url: string, signal: AbortSignal) {
  if (running === 2)
    await new Promise<void>((resolve) => waiting.push(resolve));
  else running++;
  try {
    return await fetchJson(url, signal);
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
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
    const result = scheduled(url, controller.signal).finally(() => {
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

type Series = { downloads: Download[] };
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
          }
        }),
      );
    }
    days.push(...aggregateDays(series, { start, end }));
    start = shiftDate(end, 1);
  }
  return days;
}
