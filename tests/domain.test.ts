import assert from "node:assert/strict";
import { test } from "node:test";
import {
  displaySeries,
  detailUrl,
  nameFromPath,
  periodOf,
  periods,
  pageOf,
  pageItems,
  groupsOf,
  pointTotal,
  downloadTotal,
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
  assert.deepEqual(groupsOf([1, 2, 3], 2), [[1, 2], [3]]);
});
test("aggregate single, bulk and missing download entries", () => {
  assert.equal(pointTotal({ downloads: 42 }), 42);
  assert.equal(pointTotal({ one: { downloads: 2 }, two: null }), 2);
  assert.equal(downloadTotal([{ day: "2026-01-01", downloads: 3 }]), 3);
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
  const read = createCache<number>(10, 1, () => clock);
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

test("yearly counts include only days in range across calendar boundaries", () => {
  const days = [
    { day: "2025-12-31", downloads: 4 },
    { day: "2026-01-01", downloads: 3 },
    { day: "2026-01-02", downloads: 5 },
  ];
  assert.deepEqual(displaySeries(days, "last-year"), [
    { day: "2025-12-01", downloads: 4 },
    { day: "2026-01-01", downloads: 8 },
  ]);
  assert.deepEqual(displaySeries(days, "last-week"), days);
});
