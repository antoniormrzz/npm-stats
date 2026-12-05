import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregateDays,
  batches,
  buckets,
  candles,
  change28,
  maintainerCsv,
  packageCsv,
  rankDownloads,
  shiftDate,
} from "../src/domain/statistics.ts";
import { dependencyBranches } from "../src/domain/dependencies.ts";

test("CSV uses selected-period ranking, partial months and explicit unknowns", () => {
  const ranked = rankDownloads([
    { name: "z", downloads: 2 },
    { name: "x", downloads: 9 },
    { name: "a", downloads: 2 },
  ]);
  const range = { start: "2025-12-31", end: "2026-01-02" };
  assert.equal(
    maintainerCsv(ranked, range).split("\r\n")[2],
    "2,a,2025-12-31,2026-01-02,2",
  );
  const rows = buckets(
    [
      { day: range.start, downloads: 8 },
      { day: range.end, downloads: 0 },
    ],
    "last-year",
    range,
  );
  assert.equal(
    packageCsv(rows, "last-year"),
    "month,period_start,period_end,downloads\r\n2025-12,2025-12-31,2025-12-31,8\r\n2026-01,2026-01-01,2026-01-02,\r\n",
  );
  assert.equal(
    maintainerCsv(
      Array.from({ length: 90 }, (_, i) => ({ name: "x" + i, downloads: i })),
      range,
    )
      .trimEnd()
      .split("\r\n").length,
    51,
  );
});

test("chart and comparison preserve missing days, zeroes and measured candle bodies", () => {
  const start = "2025-12-01",
    series = Array.from({ length: 56 }, (_, i) => ({
      day: shiftDate(start, i),
      downloads: i < 28 ? 10 : 15,
    }));
  const end = series.at(-1)!.day;
  assert.equal(change28(series, end)?.percent, 50);
  assert.equal(change28(series.slice(1), end), null);
  assert.equal(
    change28(
      series.map((r, i) => ({ ...r, downloads: i < 28 ? 0 : 10 })),
      end,
    )?.percent,
    null,
  );
  const partial = aggregateDays([series, series.slice(1)], { start, end });
  assert.deepEqual(partial[0], { day: shiftDate(start, 1), downloads: 20 });
  const rows = buckets(series, "last-month", { start, end });
  const bars = candles(rows, "example");
  assert.deepEqual(bars, candles(rows, "example"));
  assert.equal(bars[28]?.close, 15);
  assert.equal(bars[28]?.open, 10);
  assert.ok(bars[28]!.high >= 15 && bars[28]!.low <= 10);
  rows[28].downloads = null;
  assert.equal(candles(rows, "example")[28], null);
});

test("bounded branches handle optional dependencies, duplicate names and npm aliases", () => {
  const branches = dependencyBranches({
    dependencies: { foo: "1" },
    optionalDependencies: { foo: "2" },
    peerDependencies: Object.fromEntries(
      Array.from({ length: 1000 }, (_, i) => ["p" + i, "npm:@demo/tool@^2"]),
    ),
    peerDependenciesMeta: { p0: { optional: true } },
  });
  assert.deepEqual(branches[0].nodes, [
    { name: "foo", target: "foo", range: "2", optional: true },
  ]);
  assert.equal(branches[1].total, 1000);
  assert.equal(branches[1].nodes.length, 203);
  assert.equal(branches[1].nodes[0].target, "@demo/tool");
  assert.equal(branches[1].nodes[0].optional, true);
  assert.deepEqual(dependencyBranches({}), []);
  const names = Array.from({ length: 1072 }, (_, i) => "package" + i);
  assert.equal(batches(names).length, 9);
  assert.ok(
    batches(names.map((n) => n.repeat(22))).every(
      (g) => g.join(",").length <= 6000,
    ),
  );
});
