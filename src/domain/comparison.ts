import type { Download, Period } from "./packages.ts";
import { buckets, trendBuckets, type Window } from "./statistics.ts";

type Series = { range: Window; series: Download[] };
export function compareDownloads(
  a: Series,
  b: Series,
  period: Period,
  growth: boolean,
) {
  const range = {
    start: a.range.start > b.range.start ? a.range.start : b.range.start,
    end: a.range.end < b.range.end ? a.range.end : b.range.end,
  };
  const first = trendBuckets(buckets(a.series, period, range), period);
  const second = trendBuckets(buckets(b.series, period, range), period);
  const baseline = first.findIndex(
    (r, i) => r.downloads !== null && second[i].downloads !== null,
  );
  const bases = [first[baseline]?.downloads, second[baseline]?.downloads];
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
        values: [value(r.downloads, 0), value(second[i].downloads, 1)],
      }))
      .filter((_, i) => !growth || (baseline >= 0 && i >= baseline)),
  };
}
