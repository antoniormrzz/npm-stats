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

test("decoded source limits also apply to streamed bodies without a length", async () => {
  const { BodyLimit, boundedText } =
    await import("../src/server/response-body.ts");
  let cancelled = false;
  const response = new Response(
    new ReadableStream({
      pull(c) {
        c.enqueue(new Uint8Array(8));
      },
      cancel() {
        cancelled = true;
      },
    }),
  );
  await assert.rejects(boundedText(response, 8), BodyLimit);
  assert.equal(cancelled, true);
  assert.equal(await boundedText(new Response("💚"), 4), "💚");
});

test("edge responses share identical query permutations, ignore cookies/noise, and bypass only invalid or uncacheable inputs", async () => {
  const { publicResponse } = await import("../src/server/edge-cache.ts");
  const stored = new Map<string, Response>();
  const pending: Promise<unknown>[] = [];
  const edge = {
    store: {
      async match(key: RequestInfo | URL) {
        return stored.get((key as Request).url)?.clone();
      },
      async put(key: RequestInfo | URL, value: Response) {
        stored.set((key as Request).url, value);
      },
    },
    waitUntil(p: Promise<unknown>) {
      pending.push(p);
    },
  };
  let runs = 0;
  const render = async () => ({
    value: new Response(String(++runs)),
    until: Date.now() + 23_000,
  });
  const request = (q: string, headers = {}) =>
    new Request("https://site.test/user/ai?" + q, { headers });
  const first = await publicResponse(
    request("sort=name&period=last-week"),
    render,
    edge,
  );
  assert.match(first.headers.get("cache-control")!, /s-maxage=2[23]$/);
  await Promise.all(pending);
  for (const req of [
    request("period=last-week&sort=name"),
    request("period=last-week&sort=name&utm_source=test"),
    request("period=last-week&sort=name", {
      Cookie: "session=bypass",
      "Cache-Control": "no-cache",
    }),
  ]) {
    assert.equal(await (await publicResponse(req, render, edge)).text(), "1");
  }
  for (const req of [
    request("sort=nonexistent"),
    new Request("https://site.test/search?q=react"),
    request("period=last-week&sort=name", { Authorization: "Bearer x" }),
  ]) {
    assert.equal(
      (await publicResponse(req, render, edge)).headers.get("cache-control"),
      "no-store",
    );
  }
  for (const args of [
    { value: new Response("bad", { status: 502 }), until: Infinity },
    { value: new Response("stale"), until: 0 },
  ]) {
    assert.equal(
      (
        await publicResponse(request("page=2"), async () => args, edge)
      ).headers.get("cache-control"),
      "no-store",
    );
  }
  assert.equal(stored.size, 1);
  // /api/search caches normalized queries and ignores extra params.
  const searchRes = await publicResponse(
    new Request("https://site.test/api/search?q=+react+&noise=1"),
    render,
    edge,
  );
  assert.match(searchRes.headers.get("cache-control")!, /s-maxage=2[23]$/);
  await Promise.all(pending);
  assert.equal(
    await (
      await publicResponse(
        new Request("https://site.test/api/search?q=react"),
        render,
        edge,
      )
    ).text(),
    await searchRes.text(),
  );
});

test("one Worker refresh owns stale I/O while other invocations can read the same stale value", async () => {
  let time = 100,
    loads = 0;
  const cache = createCache<number>({ now: () => time, ttl: 20 });
  await cache("x", async () => 1);
  time = 125;
  const refresh = Promise.withResolvers<number>();
  const pending: Promise<unknown>[] = [];
  const lifetime = {
    waitUntil(p: Promise<unknown>) {
      pending.push(p);
    },
  };
  const read = () =>
    cache("x", async () => {
      loads++;
      return refresh.promise;
    });
  for (let i = 0; i < 3; i++)
    assert.deepEqual(await measureFreshness(read, lifetime), {
      value: 1,
      until: 120,
    });
  assert.equal(loads, 1);
  refresh.resolve(2);
  await Promise.all(pending);
  assert.deepEqual(await measureFreshness(async () => cache.peek("x")), {
    value: 2,
    until: 145,
  });
});

test("shared portfolio JSON preserves source freshness and tolerates unavailable edge storage", async () => {
  const { sharedPortfolio } = await import("../src/server/portfolio-cache.ts");
  const { limitFreshness } = await import("../src/server/freshness.ts");
  const entries = new Map<string, Response>();
  const pending: Promise<unknown>[] = [];
  const key = (request: RequestInfo | URL) => new Request(request).url;
  const lifetime = {
    waitUntil(p: Promise<unknown>) {
      pending.push(p);
    },
    dataCache: {
      origin: "https://www.npmstats.info",
      async open() {
        return {
          async match(request: RequestInfo | URL) {
            return entries.get(key(request))?.clone();
          },
          async put(request: RequestInfo | URL, response: Response) {
            entries.set(key(request), response);
          },
        };
      },
    },
  };
  let loads = 0;
  const deadline = Date.now() + 20_000;
  const load = () =>
    sharedPortfolio(
      "/list/a",
      () => 300_000,
      async () => {
        limitFreshness(deadline);
        return { id: ++loads };
      },
    );
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await measureFreshness(load, lifetime), {
      value: { id: 1 },
      until: deadline,
    });
    await Promise.all(pending);
  }
  const broken = {
    ...lifetime,
    dataCache: {
      ...lifetime.dataCache,
      async open() {
        throw Error("Unavailable");
      },
    },
  };
  assert.deepEqual((await measureFreshness(load, broken)).value, { id: 2 });
  await assert.rejects(
    measureFreshness(
      () =>
        sharedPortfolio(
          "/list/fail",
          () => 30_000,
          async () => {
            throw Error("npm down");
          },
        ),
      lifetime,
    ),
  );
  await measureFreshness(
    () =>
      sharedPortfolio(
        "/list/stale",
        () => 30_000,
        async () => {
          limitFreshness(0);
          return "stale";
        },
      ),
    lifetime,
  );
  await Promise.all(pending);
  assert.equal(entries.size, 1);

  const failure = new Error("registry throttled");
  const fallback = {
    retainFor: (value: string[]) => (value.length ? 86_400_000 : 0),
    onError: (error: unknown) => error === failure,
  };
  const loadListing = (load: () => Promise<string[]>) =>
    measureFreshness(
      () => sharedPortfolio("/list/profile", () => 300_000, load, fallback),
      lifetime,
    );
  await loadListing(async () => ["demo"]);
  await Promise.all(pending);
  const cached = entries.get(
    new URL("/list/profile", lifetime.dataCache.origin).href,
  )!;
  assert.match(cached.headers.get("Cache-Control")!, /max-age=86700\b/);
  cached.headers.set("X-Fresh-Until", String(Date.now() - 10_000));
  const throttled = async () => {
    throw failure;
  };
  assert.deepEqual(await loadListing(throttled), { value: ["demo"], until: 0 });
  await assert.rejects(
    loadListing(async () => {
      throw Error("bad listing");
    }),
    /bad listing/,
  );
  cached.headers.set("X-Fresh-Until", String(Date.now() - 86_400_001));
  await assert.rejects(loadListing(throttled), failure);
  await loadListing(async () => []);
  await Promise.all(pending);
  const empty = entries.get(
    new URL("/list/profile", lifetime.dataCache.origin).href,
  )!;
  empty.headers.set("X-Fresh-Until", String(Date.now() - 1));
  await assert.rejects(loadListing(throttled), failure);
});
