import type { Download, Period } from "./packages.ts";

export type Window = { start: string; end: string };
export type Ranked = { name: string; downloads: number };
export type Point = Window & { downloads: number };
export type Bucket = Window & { downloads: number | null };

const periodDays: Record<Period, number> = {
  "last-day": 1,
  "last-week": 7,
  "last-month": 31,
  "last-year": 366,
};
function isUtcDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const ms = Date.parse(value);
  return (
    Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value
  );
}

export function validWindow(start: unknown, end: unknown, period: Period) {
  return (
    isUtcDate(start) &&
    isUtcDate(end) &&
    start <= end &&
    Date.parse(end) - Date.parse(start) < periodDays[period] * 86_400_000
  );
}

export function normalizeHistory(payload: unknown, period: Period) {
  if (
    !payload ||
    typeof payload !== "object" ||
    !("start" in payload) ||
    !("end" in payload) ||
    !("downloads" in payload) ||
    !Array.isArray(payload.downloads)
  )
    throw Error("Missing download range");
  const { start, end } = payload;
  if (
    typeof start !== "string" ||
    typeof end !== "string" ||
    !validWindow(start, end, period)
  )
    throw Error("Invalid download range");

  const counts = new Map<string, number>();
  for (const row of payload.downloads) {
    if (
      !row ||
      !isUtcDate(row.day) ||
      row.day < start ||
      row.day > end ||
      !Number.isSafeInteger(row.downloads) ||
      row.downloads < 0
    )
      throw Error("Invalid daily count");
    if (counts.has(row.day) && counts.get(row.day) !== row.downloads)
      throw Error("Conflicting daily counts");
    counts.set(row.day, row.downloads);
  }
  const series = [...counts.keys()]
    .sort()
    .map((day) => ({ day, downloads: counts.get(day)! }));
  const dayCount = 1 + (Date.parse(end) - Date.parse(start)) / 86_400_000;
  const sum = series.reduce((n, row) => n + row.downloads, 0);
  if (!Number.isSafeInteger(sum)) throw Error("Invalid download total");
  return {
    series,
    range: { start, end },
    total: series.length === dayCount ? sum : null,
  };
}

export function shiftDate(date: string, days: number) {
  const utc = new Date(date + "T00:00:00Z");
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

// npm defines its named windows as trailing counts of reported UTC days.
const rollingDays = {
  "last-day": 1,
  "last-week": 7,
  "last-month": 30,
  "last-year": 365,
} satisfies Record<Period, number>;

export function rollingDownloads({
  series,
  range,
}: ReturnType<typeof normalizeHistory>) {
  const result: Partial<Record<Period, number>> = {};
  for (const period of Object.keys(rollingDays) as Period[]) {
    const days = rollingDays[period];
    const first = series.length - days;
    // The normalized series has unique sorted dates, with no records past range.end.
    if (series[first]?.day === shiftDate(range.end, 1 - days)) {
      result[period] = series
        .slice(first)
        .reduce((total, row) => total + row.downloads, 0);
    }
  }
  return result;
}

// Keep names inside both the documented bulk limit and a conservative URL budget.
export function batches(names: string[]) {
  const result: string[][] = [];
  let group: string[] = [],
    length = 0;
  for (const name of names) {
    const size = encodeURIComponent(name).length + 1;
    if (group.length === 128 || length + size > 6000) {
      result.push(group);
      group = [];
      length = 0;
    }
    group.push(name);
    length += size;
  }
  if (group.length) result.push(group);
  return result;
}

export function rankDownloads(rows: Ranked[]) {
  return [...rows].sort(
    (a, b) =>
      b.downloads - a.downloads ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
}

export function aggregateDays(series: Download[][], range: Window): Download[] {
  const counts = new Map<string, { sum: number; contributors: number }>();
  for (const days of series) {
    const seen = new Set<string>();
    for (const { day, downloads } of days) {
      if (
        day < range.start ||
        day > range.end ||
        seen.has(day) ||
        !Number.isSafeInteger(downloads) ||
        downloads < 0
      )
        continue;
      seen.add(day);
      const row = counts.get(day) ?? { sum: 0, contributors: 0 };
      row.sum += downloads;
      row.contributors++;
      counts.set(day, row);
    }
  }
  return [...counts]
    .filter(([, row]) => row.contributors === series.length)
    .map(([day, row]) => ({ day, downloads: row.sum }))
    .sort((a, b) => a.day.localeCompare(b.day));
}

export function buckets(
  series: Download[],
  period: Period,
  range: Window,
): Bucket[] {
  const counts = new Map(series.map((p) => [p.day, p.downloads]));
  const rows: Bucket[] = [];
  for (let day = range.start; day <= range.end; day = shiftDate(day, 1)) {
    const count = counts.get(day);
    const value =
      count !== undefined && Number.isSafeInteger(count) && count >= 0
        ? count
        : null;
    const last = rows.at(-1);
    if (
      period === "last-year" &&
      last &&
      last.start.slice(0, 7) === day.slice(0, 7)
    ) {
      last.end = day;
      last.downloads =
        last.downloads === null || value === null
          ? null
          : last.downloads + value;
    } else rows.push({ start: day, end: day, downloads: value });
    if (day === range.end) break;
  }
  return rows;
}

export function isPartialMonth(row: Window) {
  return !row.start.endsWith("-01") || !shiftDate(row.end, 1).endsWith("-01");
}

export function trendBuckets(rows: Bucket[], period: Period) {
  return period === "last-year"
    ? rows.filter((row) => !isPartialMonth(row))
    : rows;
}

export function change28(series: Download[], end: string) {
  const days = buckets(series, "last-month", {
    start: shiftDate(end, -55),
    end,
  });
  if (days.some((d) => d.downloads === null)) return null;
  const total = (rows: Bucket[]) =>
    rows.reduce((s, r) => s + (r.downloads ?? 0), 0);
  const before = total(days.slice(0, 28)),
    after = total(days.slice(28));
  return {
    before,
    after,
    difference: after - before,
    percent: before ? (100 * (after - before)) / before : after ? null : 0,
  };
}

export function candles(rows: Bucket[], seed: string, previous?: number) {
  return rows.map((row, index) => {
    const close = row.downloads;
    if (close === null) return null;
    const open = (index === 0 ? previous : rows[index - 1]?.downloads) ?? close;
    let hash = 2166136261;
    for (const ch of seed + row.start)
      hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
    const spread = Math.min(
      Math.abs(close - open) * 0.23,
      Math.max(close, open) * 0.06,
    );
    const fraction = (hash >>> 0) / 4294967295;
    return {
      open,
      close,
      high: Math.max(open, close) + spread * (0.3 + fraction * 0.7),
      low: Math.max(0, Math.min(open, close) - spread * (1 - fraction * 0.7)),
    };
  });
}

export function csv(rows: (string | number | null)[][]) {
  return (
    rows
      .map((row) =>
        row
          .map((value) => {
            const s = String(value ?? "");
            return /[",\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
          })
          .join(","),
      )
      .join("\r\n") + "\r\n"
  );
}
export function maintainerCsv(ranked: Ranked[], range: Window) {
  return csv([
    ["rank", "package", "period_start", "period_end", "downloads"],
    ...ranked
      .slice(0, 50)
      .map((p, i) => [i + 1, p.name, range.start, range.end, p.downloads]),
  ]);
}
export function packageCsv(
  rows: Bucket[],
  period: Period,
  column: "downloads" | "cdn_hits" = "downloads",
) {
  return period === "last-year"
    ? csv([
        ["month", "period_start", "period_end", column],
        ...rows.map((r) => [r.start.slice(0, 7), r.start, r.end, r.downloads]),
      ])
    : csv([["date", column], ...rows.map((r) => [r.start, r.downloads])]);
}
