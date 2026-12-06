import test from "node:test";
import assert from "node:assert/strict";
import { dailySeriesCache } from "../src/client/series-cache.ts";
test("reuse only covered dates from the correct package until their own deadline", () => {
  let time = Date.parse("2026-04-10");
  const cache = dailySeriesCache(() => time);
  const rows = ["2026-04-01", "2026-04-03", "2026-04-04"].map((day) => ({
    day,
    downloads: 0,
  }));
  const range = { start: "2026-04-01", end: "2026-04-05" };
  cache.save("one", rows);
  assert.deepEqual(cache.read("one", range), {
    rows,
    gaps: [
      { start: "2026-04-02", end: "2026-04-02" },
      { start: "2026-04-05", end: "2026-04-05" },
    ],
  });
  assert.deepEqual(cache.read("two", range).gaps, [range]);
  time += 3_600_000;
  assert.deepEqual(cache.read("one", range).rows, [rows[0]]);
});

test("fragmented coverage needs at most one recovery request for the full window", () => {
  const cache = dailySeriesCache();
  cache.save(
    "x",
    [2, 4, 6, 8].map((n) => ({ day: "2026-12-0" + n, downloads: n })),
  );
  const range = { start: "2026-12-01", end: "2026-12-09" };
  assert.deepEqual(cache.read("x", range), { rows: [], gaps: [range] });
});
