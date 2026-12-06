import assert from "node:assert/strict";
import test from "node:test";
import { orderedPackages, userCandidate } from "../src/domain/search.ts";
import { searchCache } from "../src/server/search-cache.ts";

test("rank exact, prefix, then keyword matches with stable order and unique names", () => {
  assert.deepEqual(
    orderedPackages(
      "vue",
      ["other", "vue-z", "vue", "other", "vue-a"].map((name) => ({ name })),
    ).map((p) => p.name),
    ["vue", "vue-z", "vue-a", "other"],
  );
  assert.equal(userCandidate("@Owner"), "owner");
  assert.equal(userCandidate("@scope/tool"), null);
  assert.equal(userCandidate("two words"), null);
});
test("cancelling one reader preserves shared work, cancelling all allows immediate retry", async () => {
  const cache = searchCache<string>(() => 10000);
  let calls = 0;
  let upstream!: AbortSignal;
  let finish!: (s: string) => void;
  const load = (signal: AbortSignal) => {
    calls++;
    upstream = signal;
    return new Promise<string>((resolve) => {
      finish = resolve;
    });
  };
  const a = new AbortController(),
    b = new AbortController();
  const first = cache.read("query", a.signal, load);
  const second = cache.read("query", b.signal, load);
  assert.equal(calls, 1);
  a.abort();
  await assert.rejects(first, { name: "AbortError" });
  assert.equal(upstream.aborted, false);
  const oldFinish = finish;
  b.abort();
  await assert.rejects(second, { name: "AbortError" });
  assert.equal(upstream.aborted, true);
  const third = cache.read("query", new AbortController().signal, load);
  oldFinish("old");
  finish("new");
  assert.equal(await third, "new");
  assert.equal(cache.peek("query"), "new");
  assert.equal(calls, 2);
});

test("large search descriptions cannot exhaust the shared result cache", async () => {
  const cache = searchCache<string>(() => 300000, 100);
  const signal = new AbortController().signal;
  await cache.read("a", signal, async () => "alpha");
  await cache.read("b", signal, async () => "beta");
  assert.equal(cache.peek("a"), undefined);
  assert.equal(cache.peek("b"), "beta");
  assert.equal(
    await cache.read("big", signal, async () => "x".repeat(100)),
    "x".repeat(100),
  );
  assert.equal(cache.peek("big"), undefined);
});
