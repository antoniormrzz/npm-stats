import test from "node:test";
import assert from "node:assert/strict";
import {
  monthlyPortfolio,
  reachTier,
  reachTiers,
} from "../src/domain/reach.ts";

test("each fixed monthly tier starts exactly at its lower bound", () => {
  for (let i = 0; i < reachTiers.length; i++) {
    const tier = reachTiers[i];
    assert.equal(reachTier(tier.minimum).id, tier.id);
    if (tier.minimum > 0)
      assert.equal(reachTier(tier.minimum - 1).id, reachTiers[i + 1].id);
  }
  for (const total of [undefined, -1, NaN, Infinity, 4.5])
    assert.equal(reachTier(total).id, "unknown");
});
test("score includes scoped packages once and distinguishes incomplete data from zero", () => {
  const counts = new Map<string, number | undefined>([
    ["demo", 80_000],
    ["@team/other", 20_000],
  ]);
  assert.equal(monthlyPortfolio(counts, 2), 100_000);
  assert.equal(monthlyPortfolio(counts, 3), undefined);
  counts.set("demo", undefined);
  assert.equal(monthlyPortfolio(counts, 2), undefined);
  assert.equal(monthlyPortfolio(new Map([["demo", 0]]), 1), 0);
  assert.equal(
    monthlyPortfolio(
      new Map([
        ["a", Number.MAX_SAFE_INTEGER],
        ["b", 1],
      ]),
      2,
    ),
    undefined,
  );
});
