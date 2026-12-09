import assert from "node:assert/strict";
import { test } from "node:test";
import {
  detailUrl,
  nameFromPath,
  periodOf,
  periods,
  pageOf,
  pageItems,
  packageInfo,
  installCommand,
} from "../src/domain/packages.ts";
import { createCache } from "../src/server/cache.ts";

test("published links round trip once for all four periods", () => {
  for (const p of Object.keys(periods)) {
    const url = new URL(
      detailUrl("package", "@scope/name", periodOf(p)),
      "http://test",
    );
    assert.equal(url.pathname, "/package/%40scope%2Fname");
    assert.equal(nameFromPath(url.pathname, "package"), "@scope/name");
    assert.equal(url.searchParams.get("period"), p);
  }
  assert.equal(nameFromPath("/package/%2540scope%252Fname", "package"), "");
  assert.equal(periodOf(null), "last-month");
  assert.equal(pageOf("0"), 0);
  assert.equal(pageOf("1.5"), 0);
  assert.equal(pageOf(null), 1);
  assert.deepEqual(
    pageItems(
      Array.from({ length: 11 }, (_, i) => i),
      2,
    ),
    [10],
  );
});
test("README sources follow registry, version, and other tags in order", () => {
  const metadata = {
    "dist-tags": { latest: "2", old: "1" },
    versions: { "2": { readme: "new" }, "1": { readme: "old" } },
    homepage: "https://example.org",
  };
  assert.equal(
    packageInfo({ ...metadata, readme: "registry" }).readme,
    "registry",
  );
  assert.equal(packageInfo(metadata).readme, "new");
  metadata.versions["2"].readme = "";
  assert.equal(packageInfo(metadata).readme, "old");
  metadata.versions["1"].readme = "";
  assert.equal(packageInfo(metadata).readme, undefined);
  assert.equal(packageInfo(metadata).home, "https://example.org");
});
test("copyable commands preserve each manager’s flags and argument ordering", () => {
  for (const manager of ["npm", "pnpm", "yarn"] as const)
    for (const location of ["dependency", "devDependency", "global"] as const)
      for (const remove of [true, false])
        for (const workspace of [true, false]) {
          const result = installCommand(
            "demo",
            manager,
            location,
            remove,
            workspace,
          );
          assert.equal(result.split(" ")[0], manager);
          assert.ok(result.includes("demo"));
          assert.equal(
            result.includes("-D"),
            location === "devDependency" && !remove,
          );
          assert.equal(
            result.includes("workspace-name"),
            workspace && location !== "global",
          );
          assert.equal(
            result.includes(manager === "yarn" ? " global " : " -g "),
            location === "global",
          );
        }
  assert.equal(
    installCommand("demo", "yarn", "devDependency", false, true),
    "yarn workspace <workspace-name> add demo -D",
  );
  assert.equal(
    installCommand("demo", "pnpm", "dependency", true, true),
    "pnpm remove demo --filter <workspace-name>",
  );
  assert.equal(
    installCommand("demo", "npm", "global", true, false),
    "npm r -g demo",
  );
});
test("cache deduplicates reads, serves stale during refresh, evicts and retries failures", async () => {
  let clock = 0,
    calls = 0;
  const read = createCache<number>({ ttl: 10, capacity: 1, now: () => clock });
  const load = async () => ++calls;
  assert.deepEqual(
    await Promise.all([read("a", load), read("a", load)]),
    [1, 1],
  );
  clock = 11;
  assert.deepEqual(
    await Promise.all([read("a", load), read("a", load)]),
    [1, 1],
  );
  await new Promise((r) => setImmediate(r));
  assert.equal(await read("a", load), 2);
  await read("b", load);
  assert.equal(await read("a", load), 4);
  await assert.rejects(
    read("fail", async () => {
      throw Error("offline");
    }),
  );
  assert.equal(await read("fail", load), 5);
});

test("stale snapshots retain their dates, back off, and expire; confirmed removals invalidate", async () => {
  let now = 0,
    calls = 0;
  const removed = Error("unpublished");
  const read = createCache<string>({
    ttl: 10,
    staleFor: 20,
    retryDelay: 15,
    now: () => now,
    invalidateOn: (e) => e === removed,
  });
  const unavailable = async () => {
    calls++;
    throw Error("offline");
  };
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  await read("a", async () => "2026-01-01");
  now = 11;
  const wave = await Promise.all(
    Array.from({ length: 10 }, () => read("a", unavailable)),
  );
  assert.deepEqual(new Set(wave), new Set(["2026-01-01"]));
  await settle();
  assert.equal(calls, 1);
  now = 20;
  assert.equal(await read("a", unavailable), "2026-01-01");
  assert.equal(calls, 1);
  now = 27;
  await read("a", unavailable);
  await settle();
  now = 31;
  await assert.rejects(read("a", unavailable), /offline/);
  assert.equal(calls, 2);
  now = 43;
  assert.equal(await read("a", async () => "2026-01-02"), "2026-01-02");
  now += 11;
  const missing = async () => {
    throw removed;
  };
  await read("a", missing);
  await settle();
  await assert.rejects(read("a", missing), /unpublished/);
  assert.equal(await read("a", async () => "republished"), "republished");
});

test("README paths follow the selected repository even if only the root metadata gives its directory", () => {
  const manifest = { repository: "git+https://github.com/example/mono.git" };
  const pack = {
    "dist-tags": { latest: "1" },
    versions: { "1": manifest },
    repository: {
      url: "https://github.com/example/mono",
      directory: "packages/widget",
    },
  };
  assert.equal(packageInfo(pack).directory, "packages/widget");
  assert.equal(
    packageInfo({
      ...pack,
      versions: {
        "1": { repository: "https://other.example/github.com/example/mono" },
      },
      repository: undefined,
    }).repo,
    "",
  );
  assert.equal(
    packageInfo({
      ...pack,
      repository: {
        ...pack.repository,
        url: "https://github.com/example/other",
      },
    }).directory,
    "",
  );
});
