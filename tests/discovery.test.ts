import { cdnHistory } from "../src/domain/cdn.ts";
import { change28 } from "../src/domain/statistics.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { npmAlias } from "../src/domain/aliases.ts";
import { compareDownloads } from "../src/domain/comparison.ts";
import {
  executables,
  installCommand,
  packageInfo,
} from "../src/domain/packages.ts";
import { licenseBadge } from "../src/domain/license.ts";
import {
  releaseCatalog,
  releaseGraph,
  releaseIndex,
  releasePair,
  declarations,
  changes,
} from "../src/domain/releases.ts";
import { declaresTypes, communityName } from "../src/domain/type-evidence.ts";
import { bundledTypes } from "../src/domain/type-files.ts";

test("npm aliases preserve periods, scope and version without redirecting their own targets", () => {
  for (const [path, target] of [
    ["/~sindresorhus", "/user/sindresorhus"],
    ["/package/%40demo%2Ftool", "/package/@demo/tool"],
    [
      "/package/@demo/tool/v/1.2.0?period=last-year",
      "/package/@demo/tool?period=last-year&depVersion=1.2.0#dependencies",
    ],
    [
      "/package/@demo/tool?activeTab=readme",
      "/package/@demo/tool#readme",
    ],
    ["/package/demo?activeTab=versions", "/package/demo"],
  ]) {
    assert.equal(npmAlias(new URL(path, "https://example.org")), target);
    assert.equal(npmAlias(new URL(target, "https://example.org")), undefined);
  }
});
test("compare shared calendar observations, preserving missing values and zero baselines", () => {
  const range = { start: "2026-01-01", end: "2026-01-03" };
  const series = (counts: (number | null)[]) =>
    counts.flatMap((n, i) =>
      n === null ? [] : [{ day: "2026-01-0" + (i + 1), downloads: n }],
    );
  const a = { range, series: series([null, 5, 10]) },
    b = { range, series: series([1, 0, 1]) };
  const growth = compareDownloads([a, b], "last-week", true);
  assert.equal(growth.baseline, "2026-01-02");
  assert.equal(growth.zeroBaseline, true);
  assert.deepEqual(
    growth.rows.map((r) => r.values),
    [
      [0, null],
      [100, null],
    ],
  );
  assert.deepEqual(
    compareDownloads([a, b], "last-week", false).rows[0].values,
    [null, 1],
  );
  assert.deepEqual(compareDownloads([a, b], "last-year", false).rows, []);
});
test("type evidence resolves only published public imports and subpaths", () => {
  assert.equal(communityName("@scope/lib"), "@types/scope__lib");
  assert.equal(
    declaresTypes({ exports: { ".": { import: { types: "./mod.d.mts" } } } }),
    true,
  );
  const registryManifest = { types: "index.d.ts", readme: "docs ".repeat(15000) };
  for (const [manifest, files, expected] of [
    [{}, ["/index.d.ts"], "Bundled types"],
    [registryManifest, ["/index.d.ts"], "Bundled types"],
    [
      { main: "lib/main.js" },
      ["/lib/main.js", "/lib/main.d.ts"],
      "Bundled types",
    ],
    [{ typings: "lib/public.d.ts" }, ["/lib/public.d.ts"], "Bundled types"],
    [
      { typesVersions: { "*": { "*": ["compat/*"] } } },
      ["/compat/index.d.ts"],
      "Bundled types",
    ],
    [
      { exports: { ".": { import: "./index.mjs", require: "./index.cjs" } } },
      ["/index.d.mts", "/index.cjs"],
      "Types for some entry points",
    ],
    [
      { exports: { "./feature/*": "./dist/*.js" } },
      ["/dist/a.js", "/dist/a.d.ts"],
      "Bundled types",
    ],
    [
      { exports: { ".": "./index.js", "./feature": "./feature.js" } },
      ["/index.d.ts", "/feature.js"],
      "Types for some entry points",
    ],
    [
      { exports: "./index.js" },
      ["/index.js", "/private/internal.d.ts"],
      "No declarations found",
    ],
  ] as const)
    assert.equal(
      bundledTypes("tool", manifest, [...files]),
      expected,
      JSON.stringify(manifest),
    );
});
test("license terms preserve identifiers, explicit restrictions and compound expressions", () => {
  for (const [value, tone] of [
    ["MIT", "green"],
    ["Apache-2.0", "green"],
    ["LGPL-3.0-only", "teal"],
    ["CC-BY-NC-4.0", "yellow"],
    ["CC-BY-ND-4.0", "orange"],
    ["UNLICENSED", "red"],
    ["SEE LICENSE IN terms.txt", "gray"],
    ["", "gray"],
  ])
    assert.equal(licenseBadge(value).tone, tone);
  assert.match(
    licenseBadge("MIT OR Apache-2.0").summary,
    /Choose a license option/,
  );
  assert.match(licenseBadge("MIT AND ISC").summary, /Both sets of terms/);
  assert.match(
    licenseBadge("GPL-2.0-only WITH Classpath-exception-2.0").summary,
    /exception/,
  );
});
test("release chronology deduplicates snapshots and compares full declarations before graph limits", () => {
  const deps = Object.fromEntries(
    Array.from({ length: 300 }, (_, i) => ["lib-" + i, "1"]),
  );
  const before = { dependencies: deps },
    after = {
      dependencies: { ...deps, "lib-299": "2" },
      peerDependencies: { external: "3" },
      peerDependenciesMeta: { external: { optional: true } },
    };
  const pack = {
    "dist-tags": { latest: "1.0.0" },
    versions: { "2.0.0": after, "1.1.0-beta.1": before, "1.0.0": before },
    time: {
      created: "2019-01-01",
      "1.0.0": "2020-01-01",
      "1.1.0-beta.1": "2021-01-01",
      "2.0.0": "2022-01-01",
    },
  };
  const c = releaseCatalog(pack);
  assert.equal(c.snapshots?.length, 2);
  assert.equal(c.releases[0].version, "1.0.0");
  assert.equal(releaseCatalog(pack, 120).snapshots, null);
  const diff = releaseGraph(
    c.releases[0],
    declarations(before),
    c.releases[1],
    declarations({}),
  ).diff;
  assert.equal(diff?.total, 300);
  assert.equal(diff?.entries.length, 200);
  assert.equal(changes(before, after).length, 2);
  assert.equal(changes(before, after)[0].after, "3 · optional");
  assert.equal(packageInfo(pack).published, "2020-01-01");
  assert.equal(packageInfo(pack).firstPublished, "2019-01-01");
});
test("the timeline indexes every stable and prerelease version", () => {
  const stable = Array.from({ length: 80 }, (_, i) => "1." + i + ".0");
  const beta = Array.from({ length: 100 }, (_, i) => "2.0.0-beta." + i);
  const versions = Object.fromEntries(
    [...stable, ...beta].map((version) => [
      version,
      { dependencies: { lib: version } },
    ]),
  );
  const catalog = releaseCatalog({
    "dist-tags": { latest: stable.at(-1)! },
    versions,
  });
  assert.deepEqual(
    catalog.releases.map((r) => r.version),
    [...stable, ...beta],
  );
  assert.equal(catalog.snapshots?.length, 180);
});
test("releaseIndex sorts by SemVer so backports published after latest do not pass it", () => {
  const releases = releaseIndex({
    "dist-tags": { latest: "19.3.1" },
    versions: {
      "19.1.10": {},
      "19.3.1": {},
      "19.3.0": {},
      "19.3.1-rc.10": {},
      "19.3.1-rc.2": {},
      "0.0.1": {},
    },
    time: {
      "0.0.1": "2011-10-26T00:00:00.000Z",
      "19.3.0": "2026-09-01T00:00:00.000Z",
      "19.3.1-rc.2": "2026-10-01T00:00:00.000Z",
      "19.3.1-rc.10": "2026-10-05T00:00:00.000Z",
      "19.3.1": "2026-10-14T10:00:00.000Z",
      // Backport patch published after 19.3.1 on the same day.
      "19.1.10": "2026-10-14T10:15:00.000Z",
    },
  });
  assert.deepEqual(
    releases.map((r) => r.version),
    ["0.0.1", "19.1.10", "19.3.0", "19.3.1-rc.2", "19.3.1-rc.10", "19.3.1"],
  );
  const { selected, previous } = releasePair(releases, "19.3.1", false);
  assert.equal(selected?.version, "19.3.1");
  assert.equal(previous?.version, "19.3.0");
});
test("releaseIndex handles non-SemVer names, prerelease codenames, build metadata, and large histories", () => {
  const mixed = releaseIndex({
    "dist-tags": { latest: "1.0.0" },
    versions: {
      "1.0.0+build.2": {},
      "1.0.0": {},
      "1.0.0-shitonplate": {},
      "1.0.0-eclair": {},
      "1.0.0-gingerbread": {},
      "1.0.0-alpha.10": {},
      "1.0.0-alpha.2": {},
      shitonplate: {},
      gingerbread: {},
      eclair: {},
      "0.1": {},
    },
    time: {
      eclair: "2012-01-01T00:00:00.000Z",
      gingerbread: "2012-02-01T00:00:00.000Z",
      shitonplate: "2012-03-01T00:00:00.000Z",
      "0.1": "2011-01-01T00:00:00.000Z",
      "1.0.0": "2020-01-01T00:00:00.000Z",
      "1.0.0+build.2": "2020-01-02T00:00:00.000Z",
    },
  });
  assert.deepEqual(
    mixed.map((r) => r.version),
    [
      "0.1",
      "eclair",
      "gingerbread",
      "shitonplate",
      "1.0.0-alpha.2",
      "1.0.0-alpha.10",
      "1.0.0-eclair",
      "1.0.0-gingerbread",
      "1.0.0-shitonplate",
      "1.0.0",
      "1.0.0+build.2",
    ],
  );
  // 5,000 reversed versions sort accurately in SemVer order.
  const manyVersions = Object.fromEntries(
    Array.from({ length: 5000 }, (_, i) => [
      `${Math.floor(i / 100)}.${Math.floor((i % 100) / 10)}.${i % 10}`,
      {},
    ]).reverse(),
  );
  const sorted = releaseIndex({ "dist-tags": { latest: "49.9.9" }, versions: manyVersions });
  assert.equal(sorted[0].version, "0.0.0");
  assert.equal(sorted.at(-1)?.version, "49.9.9");
});
test("Deno, Bun and CLI inference handle scopes, ambiguous binaries and aliases", () => {
  assert.equal(
    installCommand("@x/tool", "deno", "devDependency", false, false),
    "deno add --dev npm:@x/tool",
  );
  assert.equal(
    installCommand("@x/tool", "deno", "dependency", true, false),
    "deno remove @x/tool",
  );
  assert.equal(
    installCommand("tool", "bun", "global", false, false),
    "bun add -g tool",
  );
  assert.equal(executables("@x/tool", "./cli").inferred, "tool");
  assert.equal(
    executables("kit", { one: "./one", two: "./two" }).inferred,
    undefined,
  );
  assert.equal(
    executables("kit", { one: "./one", two: "./one" }).inferred,
    "one",
  );
  assert.equal(
    executables("kit", { "--invalid": "one", usable: "two" }).inferred,
    undefined,
  );
  assert.deepEqual(executables("kit", undefined).names, []);
});

test("CDN periods and growth use only reported hits, retaining gaps and zeroes", () => {
  const dates = Object.fromEntries(
    Array.from({ length: 90 }, (_, i) => [
      new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10),
      i < 62 ? 0 : 2,
    ]),
  );
  const sample = { hits: { dates } };
  for (const [period, n] of [
    ["last-day", 1],
    ["last-week", 7],
    ["last-month", 30],
  ] as const) {
    const data = cdnHistory(sample, period);
    assert.equal(data.series.length, n);
    assert.equal(data.total, Math.min(28, n) * 2);
    assert.equal(change28(data.all, data.range.end)?.percent, null);
  }
  assert.equal(cdnHistory(sample, "last-year").total, null);
  delete dates["2026-03-24"];
  assert.equal(cdnHistory(sample, "last-month").total, null);
  assert.throws(() =>
    cdnHistory({ hits: { dates: { invalid: 42 } } }, "last-month"),
  );
});
