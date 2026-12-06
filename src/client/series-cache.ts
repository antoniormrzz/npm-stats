import type { Download } from "../domain/packages.ts";
import { shiftDate, type Window } from "../domain/statistics.ts";

// One page can hold the top 50 plus its ten visible cards. Keep at most a
// year's worth of daily observations per package; missing days are never zero.
export function dailySeriesCache(now = Date.now) {
  type Cell = { row: Download; expires: number };
  const packages = new Map<string, Map<string, Cell>>();
  function save(key: string, rows: Download[]) {
    if (!rows.length) return;
    const days = packages.get(key) ?? new Map<string, Cell>();
    packages.delete(key);
    packages.set(key, days);
    if (packages.size > 64) packages.delete(packages.keys().next().value!);
    const time = now();
    const recent = shiftDate(new Date(time).toISOString().slice(0, 10), -7);
    for (const row of rows) {
      days.delete(row.day);
      days.set(row.day, {
        row,
        expires: time + (row.day >= recent ? 1 : 24) * 3_600_000,
      });
      if (days.size > 366) days.delete(days.keys().next().value!);
    }
  }
  function read(key: string, range: Window) {
    const rows: Download[] = [],
      gaps: Window[] = [];
    const days = packages.get(key);
    if (!days) return { rows, gaps: [range] };
    const time = now();
    let gap: Window | undefined;
    for (let day = range.start; day <= range.end; day = shiftDate(day, 1)) {
      const cell = days.get(day);
      if (cell && time < cell.expires) {
        rows.push(cell.row);
        gap = undefined;
      } else if (gap) gap.end = day;
      else {
        gap = { start: day, end: day };
        gaps.push(gap);
      }
    }
    // An alternating series of missing days must not cause hundreds of fetches.
    // Re-read one bounded window if filling it selectively needs over three reads.
    if (gaps.length > 3) return { rows: [], gaps: [range] };
    return { rows, gaps };
  }
  return { read, save };
}
