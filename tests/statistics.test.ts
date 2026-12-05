import examples from "./fixtures/npm-examples.json" with { type: "json" };
import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregateDays,
  normalizeHistory,
  rollingDownloads,
  batches,
  buckets,
  candles,
  change28,
  maintainerCsv,
  packageCsv,
  rankDownloads,
  shiftDate,
  trendBuckets,
} from "../src/domain/statistics.ts";
import {
  dependencyBranches,
  dependencyLayout,
} from "../src/domain/dependencies.ts";

test("rolling download totals use reported days and preserve gaps and zeros", () => {
  const end = "2026-12-04";
  const start = shiftDate(end, -364);
  const days = Array.from({ length: 365 }, (_, i) => ({
    day: shiftDate(start, i),
    downloads: i === 364 ? 0 : 2,
  }));
  const totals = (downloads: typeof days) =>
    rollingDownloads(normalizeHistory({ start, end, downloads }, "last-year"));
  assert.deepEqual(totals(days), {
    "last-day": 0,
    "last-week": 12,
    "last-month": 58,
    "last-year": 728,
  });
  assert.deepEqual(totals(days.filter((_, i) => i !== 350)), {
    "last-day": 0,
    "last-week": 12,
  });
  assert.deepEqual(totals(days.slice(0, -1)), {});
});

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
  assert.equal(branches[1].nodes.length, 218);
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

test("branches share 20 slots and count overflow only when names are hidden", () => {
  const names = (count: number) =>
    Object.fromEntries(
      Array.from({ length: count }, (_, i) => ["pkg-" + i, "^1"]),
    );
  for (const [runtime, peers, shownRuntime, shownPeers] of [
    [0, 0, 0, 0],
    [10, 10, 10, 10],
    [13, 7, 13, 7],
    [8, 12, 8, 12],
    [14, 7, 12, 7],
    [8, 13, 8, 11],
    [10, 11, 10, 9],
    [21, 0, 19, 0],
    [0, 20, 0, 20],
    [1000, 1000, 9, 9],
  ]) {
    const branches = dependencyBranches({
      dependencies: names(runtime),
      peerDependencies: names(peers),
    });
    assert.equal(
      branches.find((b) => b.type === "runtime")?.shown ?? 0,
      shownRuntime,
    );
    assert.equal(
      branches.find((b) => b.type === "peers")?.shown ?? 0,
      shownPeers,
    );
    for (const mode of ["two", "four", "mobile"] as const) {
      const leaves = dependencyLayout(branches, mode);
      assert.equal(leaves.length, Math.min(20, runtime + peers));
      for (const left of [true, false])
        assert.ok(leaves.filter((n) => n.left === left).length <= 10);
      for (const b of branches) {
        assert.equal(
          leaves.filter((n) => n.branch === b && n.dep === null).length,
          Number(b.total > b.shown),
        );
        assert.equal(b.nodes.length, Math.min(b.total, b.shown + 200));
      }
      const positions = [{ x: 0, y: 0 }, ...leaves.map((n) => n.position)];
      const width = mode === "mobile" ? 174 : 208;
      for (const [i, a] of positions.entries())
        for (const b of positions.slice(i + 1))
          assert.ok(
            Math.abs(a.x - b.x) >= width || Math.abs(a.y - b.y) >= 66,
            "overlapping nodes in " + mode,
          );
    }
  }
});

test("yearly charts use whole UTC months, including leap February, and retain gaps", () => {
  const range = { start: "2024-01-31", end: "2024-04-03" };
  const daily = Array.from({ length: 64 }, (_, i) => ({
    day: shiftDate(range.start, i),
    downloads: 1,
  }));
  const rows = buckets(daily, "last-year", range);
  assert.deepEqual(
    trendBuckets(rows, "last-year").map((r) => r.downloads),
    [29, 31],
  );
  assert.equal(rows.at(-1)?.downloads, 3);
  const withGap = buckets(
    daily.filter((d) => d.day !== "2024-02-29"),
    "last-year",
    range,
  );
  assert.deepEqual(
    trendBuckets(withGap, "last-year").map((r) => r.downloads),
    [null, 31],
  );
  assert.equal(trendBuckets(rows, "last-month"), rows);
  assert.equal(
    trendBuckets(
      buckets(daily, "last-year", { start: "2024-02-01", end: "2024-02-28" }),
      "last-year",
    ).length,
    0,
  );
});

test("published examples decline across four successive four-week windows", () => {
  for (const [name, counts] of Object.entries(examples.dailyDownloads)) {
    const series = counts.map((downloads, i) => ({
      day: shiftDate(examples.historyStart, i),
      downloads,
    }));
    const changes = [55, 83, 111].map((i) =>
      change28(series, series[i].day)?.percent?.toFixed(1),
    );
    assert.deepEqual(
      changes,
      name === "bower" ? ["-0.8", "-3.1", "-3.1"] : ["-3.3", "-21.6", "-15.7"],
    );
  }
});

test("normalize provider coverage once for the total, table and CSV", () => {
  const start = "2026-01-01",
    end = "2026-01-03";
  const first = { day: start, downloads: 10 },
    last = { day: end, downloads: 30 };
  const read = (downloads: unknown[]) =>
    normalizeHistory({ start, end, downloads }, "last-month");
  const gap = read([last, first, first]);
  assert.deepEqual(gap.series, [first, last]);
  assert.equal(gap.total, null);
  assert.equal(buckets(gap.series, "last-month", gap.range)[1].downloads, null);
  assert.equal(
    read([last, first, first, { day: "2026-01-02", downloads: 0 }]).total,
    40,
  );
  assert.throws(() => read([first, { ...first, downloads: 9 }]), /Conflicting/);
  for (const date of ["2026-00-01", "2026-02-29", "2026-01-04", "2000-01-01"]) {
    assert.throws(() =>
      normalizeHistory({ start: date, end, downloads: [] }, "last-month"),
    );
  }
  assert.throws(() => read([{ day: end, downloads: -1 }]));
});
