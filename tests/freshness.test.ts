import assert from "node:assert/strict";
import test from "node:test";
import { createCache } from "../src/server/cache.ts";
import { measureFreshness } from "../src/server/freshness.ts";

test("composed responses inherit the oldest deadline and oversize values are never retained", async () => {
  let time = 100,
    loads = 0;
  const source = createCache<string>({
    now: () => time,
    ttl: 100,
    staleFor: 0,
  });
  const image = createCache<string>({ now: () => time, ttl: 500, staleFor: 0 });
  const read = () => source("pkg", async () => String(++loads));
  await read();
  time = 180;
  const result = await measureFreshness(() => image("image", read));
  assert.deepEqual(result, { value: "1", until: 200 });
  time = 201;
  assert.equal(await image("image", read), "2");
  const bounded = createCache<string>({
    bytes: { max: 8, size: (v) => v.length },
  });
  for (const [key, value] of [
    ["a", "111"],
    ["b", "222"],
    ["c", "123456789"],
  ]) {
    assert.equal(await bounded(key, async () => value), value);
  }
  assert.equal(bounded.peek("a"), undefined);
  assert.equal(bounded.peek("b"), "222");
  assert.equal(bounded.peek("c"), undefined);
});

test("worker invocations share completed values and isolate pending network operations", async () => {
  const cache = createCache<number>();
  let calls = 0,
    release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const read = () =>
    cache("a", async () => {
      const n = ++calls;
      await gate;
      return n;
    });
  const lifetime = { waitUntil() {} };
  const first = measureFreshness(() => Promise.all([read(), read()]), lifetime);
  const second = measureFreshness(read, lifetime);
  assert.equal(calls, 2);
  release();
  assert.deepEqual((await first).value, [1, 1]);
  assert.equal((await second).value, 2);
  await measureFreshness(read, lifetime);
  assert.equal(calls, 2);
});

test("only confirmed misses are reusable and a newly published package is visible after expiry", async () => {
  let time = 0,
    attempts = 0;
  const gone = new Error("404");
  const lookup = createCache<string>({
    now: () => time,
    invalidateOn: (err) => err === gone,
    negativeFor: 30_000,
  });
  const fail = async () => {
    attempts++;
    throw gone;
  };
  await assert.rejects(lookup("x", fail));
  await assert.rejects(lookup("x", fail));
  assert.equal(attempts, 1);
  time = 30_001;
  await assert.rejects(
    lookup("x", async () => {
      throw Error("503");
    }),
  );
  assert.equal(await lookup("x", async () => "published"), "published");
});
