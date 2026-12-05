import type { Download, Period } from "./packages.ts";
import { buckets, trendBuckets, type Window } from "./statistics.ts";

type Series = { range: Window; series: Download[] };
export function compareDownloads(
  series: Series[],
  period: Period,
  growth: boolean,
) {
  const range = {
    start: series
      .map((s) => s.range.start)
      .sort()
      .at(-1)!,
    end: series.map((s) => s.range.end).sort()[0],
  };
  const columns = series.map((s) =>
    trendBuckets(buckets(s.series, period, range), period),
  );
  const first = columns[0] ?? [];
  const baseline = first.findIndex((_, i) =>
    columns.every((c) => c[i].downloads !== null),
  );
  const bases = columns.map((c) => c[baseline]?.downloads);
  const zeroBaseline = growth && bases.some((v) => v === 0);
  function value(n: number | null, i: number) {
    if (!growth || n === null) return n;
    const base = bases[i];
    return base ? 100 * (n / base - 1) : null;
  }
  return {
    zeroBaseline,
    baseline: first[baseline]?.start,
    rows: first
      .map((r, i) => ({
        date: r.start,
        end: r.end,
        values: columns.map((c, j) => value(c[i].downloads, j)),
      }))
      .filter((_, i) => !growth || (baseline >= 0 && i >= baseline)),
  };
}
