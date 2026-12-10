import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cleanDescription,
  detailUrl,
  nameFromPath,
  periodOf,
  periods,
  pageOf,
  pageItems,
  packageInfo,
  primaryVersion,
  repoUrl,
  installCommand,
} from "../src/domain/packages.ts";
import { createCache } from "../src/server/cache.ts";

test("published links round trip once for all four periods", () => {
  for (const p of Object.keys(periods)) {
    const url = new URL(
      detailUrl("package", "@scope/name", periodOf(p)),
      "http://test",
    );
    assert.equal(url.pathname, "/package/@scope/name");
    assert.equal(nameFromPath(url.pathname, "package"), "@scope/name");
    assert.equal(
      url.searchParams.get("period"),
      p === "last-month" ? null : p,
    );
  }
  assert.equal(nameFromPath("/package/%40scope%2Fname", "package"), "@scope/name");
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

test("repository parsing accepts GitHub shorthands, www URLs, and safe monorepo directories", () => {
  const fromRepo = (repository: unknown, bugs?: unknown) =>
    packageInfo({
      "dist-tags": { latest: "1.0.0" },
      versions: {
        "1.0.0": {
          repository: repository as never,
          bugs: bugs as never,
        },
      },
    });
  for (const input of [
    "github:expressjs/express",
    "github:expressjs/express#main",
    "github:expressjs/express.git",
    "expressjs/express",
    "expressjs/express#v5",
    "expressjs/express.git",
    "https://www.github.com/expressjs/express",
    "git+ssh://git@github.com:expressjs/express.git",
    { url: "github:expressjs/express" },
  ])
    assert.equal(
      fromRepo(input).repo,
      "https://github.com/expressjs/express",
      String(input),
    );

  const mono = fromRepo({
    url: "github:example/mono",
    directory: "packages/widget",
  });
  assert.equal(mono.repo, "https://github.com/example/mono");
  assert.equal(mono.directory, "packages/widget");

  const merged = packageInfo({
    "dist-tags": { latest: "1.0.0" },
    versions: { "1.0.0": { repository: "example/mono" } },
    repository: {
      url: "https://github.com/example/mono",
      directory: "packages/core",
    },
  });
  assert.equal(merged.repo, "https://github.com/example/mono");
  assert.equal(merged.directory, "packages/core");

  for (const rejected of [
    "gitlab:example/repo",
    "bitbucket:example/repo",
    "https://gitlab.com/example/repo",
    "gitlab.com/example/repo",
    "example/repo/extra",
    "example/..",
  ])
    assert.equal(fromRepo(rejected).repo, "", rejected);
  assert.equal(fromRepo(undefined, { url: "example/repo" }).repo, "");

  assert.equal(repoUrl("", "packages/a"), "");
  assert.equal(
    repoUrl("https://github.com/demo/project"),
    "https://github.com/demo/project",
  );
  assert.equal(
    repoUrl("https://github.com/demo/project", "packages/compiler"),
    "https://github.com/demo/project/tree/HEAD/packages/compiler",
  );
  assert.equal(
    repoUrl("https://github.com/demo/project", "/./packages\\my pkg/"),
    "https://github.com/demo/project/tree/HEAD/packages/my%20pkg",
  );
  assert.equal(
    repoUrl("https://github.com/demo/project", "../../other/repo"),
    "https://github.com/demo/project",
  );
  assert.equal(
    repoUrl("https://github.com/demo/project", "packages/../secret"),
    "https://github.com/demo/project",
  );
});

test("primaryVersion falls back cleanly beyond latest and beta dist-tags", () => {
  assert.equal(
    primaryVersion(
      { latest: "2.0.0", beta: "3.0.0-beta.1", next: "3.0.0-next.1" },
      { "2.0.0": {}, "3.0.0-beta.1": {}, "3.0.0-next.1": {} },
    ),
    "2.0.0",
  );
  assert.equal(
    primaryVersion(
      { beta: "3.0.0-beta.1", next: "3.0.0-next.1" },
      { "3.0.0-beta.1": {}, "3.0.0-next.1": {} },
    ),
    "3.0.0-beta.1",
  );
  assert.equal(
    primaryVersion(
      { canary: "0.0.0-canary.4" },
      { "0.0.0-canary.4": {} },
    ),
    "0.0.0-canary.4",
  );
  assert.equal(
    primaryVersion(
      { latest: "9.9.9", next: "1.0.0-next.1" },
      { "1.0.0-next.1": {} },
    ),
    "1.0.0-next.1",
  );
  assert.equal(
    primaryVersion({}, { "0.1.0": {}, "0.2.0": {} }),
    "0.2.0",
  );
  assert.equal(primaryVersion({ next: "4.0.0-next.2" }), "4.0.0-next.2");
  assert.equal(
    packageInfo({
      "dist-tags": { canary: "2.0.0-canary.1" },
      versions: { "2.0.0-canary.1": { description: "Canary build" } },
    }).version,
    "2.0.0-canary.1",
  );
  assert.throws(
    () =>
      packageInfo({
        "dist-tags": { latest: "1.0.0" },
        versions: {},
      }),
    /Missing published version/,
  );
});

test("cleanDescription strips raw/truncated HTML and badge scrapes while preserving plain text", () => {
  const heroiconsRaw =
    '<p align="center">   <a href="https://heroicons.com" target="_blank">     <picture>       <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/tailwindlabs/heroicons/HEAD/.github/logo-dark.svg">       <source media="(pref';
  // Real live npm auto-generated descriptions that reduce to nothing:
  const emptyScrapes = [
    heroiconsRaw,
    // @sentry/conventions
    '<p align="center">   <a href="https://sentry.io/?utm_source=github&utm_medium=logo" target="_blank">     <picture>       <source srcset="https://sentry-brand.storage.googleapis.com/sentry-logo-white.png" media="(prefers-color-scheme: dark)" />       <sour',
    // superjson
    '<p align="center">   <img alt="superjson" src="./docs/superjson-banner.png" width="800" /> </p>',
    // incur
    '<picture>   <source media="(prefers-color-scheme: dark)" srcset=".github/logo-dark.svg">   <source media="(prefers-color-scheme: light)" srcset=".github/logo-light.svg">   <img alt="incur" src=".github/logo-light.svg" width="100%" height="140px"> </pictur',
    // @moralisweb3/analytics (unquoted attribute + trailing truncated heading)
    '<div align="center">     <a align="center" href="https://moralis.io" target="_blank">       <img src="https://raw.githubusercontent.com/MoralisWeb3/moralis-analytics-js/main/assets/moralis-logo.svg" alt="Moralis Analytics" height=200/>     </a>     <h1 al',
    // Quoted ">" inside HTML attribute
    '<p align="center"><img alt="React > 18" src="https://example.com/logo.svg" /></p>',
    // Punctuation-only remainder between linked images
    '<p align="center"><a href="https://example.com"><img src="https://example.com/a.svg" /></a> · <a href="https://example.com"><img src="https://example.com/b.svg" /></a></p>',
    // Truncated HTML comment
    "<!-- banner comment truncated at 255 chars",
    // stream-combiner
    "[![npm version](https://img.shields.io/npm/v/stream-combiner.svg)](https://npmjs.org/package/stream-combiner)  [![Travis CI](https://travis-ci.org/dominictarr/stream-combiner.svg)](https://travis-ci.org/dominictarr/stream-combiner)",
    // @tegrus/cli (truncated right after "(" with empty URL)
    "[![npm version](https://img.shields.io/npm/v/@tegrus/cli.svg?style=flat-square)](https://www.npmjs.com/package/@tegrus/cli) [![XO code style](https://shields.io/badge/code_style-5ed9c7?logo=xo&labelColor=gray)](https://github.com/xojs/xo) [![Types in JS](",
    // omnibus-rxjs (truncated mid-alt-text)
    "[![Travis CI](https://api.travis-ci.com/deanrad/omnibus-rxjs.svg)](https://travis-ci.com/deanrad/omnibus-rxjs) ![Code Coverage](https://shields.io/badge/coverage-100%25-brightgreen) [![Maintainability",
    // Reference badges and truncated reference badges
    "[![CI][ci-badge]][ci-url] [![Cov][cov-ba",
    "[npm-badge]: https://img.shields.io/npm/v/demo.svg [ci-badge]: https://img.shields.io/github/ci.svg",
  ];
  for (const sample of emptyScrapes) {
    assert.equal(cleanDescription(sample), undefined, sample);
  }
  assert.equal(
    cleanDescription(
      '<p align="center">Fast &amp; simple&#x27;s icons &mdash; &#169; 2026</p>',
    ),
    "Fast & simple's icons — © 2026",
  );
  assert.equal(
    cleanDescription(
      '<p align="center"><img src="logo.svg" alt="Logo"></p> <p>Beautiful SVG icons</p> <source media="(pref',
    ),
    "Beautiful SVG icons",
  );
  assert.equal(
    cleanDescription(
      "[![CI](https://img.shields.io/a.svg)](https://github.com/a/b) Fast JSON parser",
    ),
    "Fast JSON parser",
  );
  // Real Markdown heading + links (scoops-headless, @sidekickicons/svelte, @arpite/arpite)
  assert.equal(
    cleanDescription(
      "#### Scoops-headless is a headless ui component like [HeadlessUI](https://headlessui.com/)",
    ),
    "Scoops-headless is a headless ui component like HeadlessUI",
  );
  assert.equal(
    cleanDescription(
      "Svelte package that combines [Heroicons](https://github.com/tailwindlabs/heroicons) and [Sidekickicons](https://github.com/ndri/sidekickicons).",
    ),
    "Svelte package that combines Heroicons and Sidekickicons.",
  );
  assert.equal(
    cleanDescription(
      "An open-source Laravel library for building high-quality, accessible applications and administration dashboards. Built using [Inertia.js](https://inertiajs.com/), [React](https://reactjs.org/), [TailwindCSS](https://tailwindcss.com/), and [HeadlessUI](htt",
    ),
    "An open-source Laravel library for building high-quality, accessible applications and administration dashboards. Built using Inertia.js, React, TailwindCSS, and HeadlessUI",
  );
  // Runaway length cap at word boundary
  const longText = "word ".repeat(100).trim();
  const capped = cleanDescription(longText);
  assert.ok(capped && capped.length <= 301 && capped.endsWith("…"));
  // Plain-text descriptions containing angle brackets, generics, tag names, or backticked HTML stay intact.
  const untouched = [
    "Fast, unopinionated, minimalist web framework",
    "#1 React state library",
    "Polyfill for React <18",
    "Compare a < b and b > c",
    "Type-safe Promise<T> and Map<K, V> utilities",
    "Render <svg> and <canvas> elements in React",
    "A lightweight <Component /> wrapper for Vue",
    "Parse <html> and <xml> documents",
    'Parse `<a href="https://example.com">` tags in HTML',
    "Converts Markdown ![alt](url) to HTML",
  ];
  for (const text of untouched) {
    assert.equal(cleanDescription(text), text);
  }
  assert.equal(
    packageInfo({
      "dist-tags": { latest: "2.2.0" },
      description: heroiconsRaw,
      versions: { "2.2.0": { description: heroiconsRaw } },
    }).description,
    undefined,
  );
  assert.equal(
    packageInfo({
      "dist-tags": { latest: "2.2.0" },
      description: "Clean fallback description",
      versions: { "2.2.0": { description: heroiconsRaw } },
    }).description,
    "Clean fallback description",
  );
});
