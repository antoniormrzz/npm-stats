import { createServer } from "node:http";
import examples from "./fixtures/npm-examples.json" with { type: "json" };

// Replay public manifests and daily counts without depending on live npm latency.
const histories = Object.fromEntries(
  Object.entries(examples.dailyDownloads).map(([name, values]) => [
    name,
    values.map((downloads, i) => ({
      day: new Date(Date.parse(examples.historyStart) + i * 86400000)
        .toISOString()
        .slice(0, 10),
      downloads,
    })),
  ]),
);
const requests = new Map();
const twigDownloads = {
  twig: 2_170_086,
  "common-api": 172,
  "console-weather": 135,
  "transit-api": 82,
  "wolfram-alpha-api": 77,
  "small-a": 65,
  "small-b": 64,
  "small-c": 62,
  "small-d": 59,
};
const series = [
  { day: "2026-01-01", downloads: 10 },
  { day: "2026-01-02", downloads: 20 },
  { day: "2026-01-03", downloads: 30 },
];
const server = createServer(async (req, res) => {
  if (process.send) {
    const end = res.end.bind(res);
    res.end = (body, ...args) => {
      process.send({
        read: req.url,
        browser: Boolean(req.headers.origin),
        status: res.statusCode,
        bytes:
          typeof body === "string"
            ? Buffer.byteLength(body)
            : (body?.length ?? 0),
      });
      return end(body, ...args);
    };
  }
  const url = new URL(req.url, "http://localhost");
  const path = decodeURIComponent(url.pathname);
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Access-Control-Allow-Origin", "*");
  function send(data, status = 200) {
    res.statusCode = status;
    res.end(JSON.stringify(data));
  }
  if (url.origin !== "http://localhost") return send({}, 403);
  if (path === "/files/typescript@1.0.0/README.md") {
    res.setHeader("Content-Type", "text/markdown");
    return res.end(
      '# TypeScript\n\n[Usage](#usage)\n\n## Usage\n\n<details><summary>Example</summary><img src="media/demo.png" alt="Demo" width="32"></details>\n\n<picture><source media="(prefers-color-scheme: dark)" srcset="media/dark.png 1x, media/dark-large.png 2x"><img src="media/light.png" srcset="media/light.png 1x, https://example.org/light-large.png 2x" alt="Theme logo"></picture>\n\n<form>Unsupported form</form>\n\n| Tool | Version |\n| --- | --- |\n| tsc | 1 |',
    );
  }
  // The production CDN rejects percent-encoded scope markers.
  if (url.pathname === "/files/@angular/material@22.3.2/README.md") {
    res.setHeader("Content-Type", "text/markdown");
    return res.end(
      "# Angular Material\n\nThe sources are in the [Angular Material](https://github.com/angular/components) repo.",
    );
  }
  if (url.pathname === "/files/lowercase-readme@1.0.0/readme.md") {
    res.setHeader("Content-Type", "text/markdown");
    return res.end("# Lowercase Readme\n\nLoaded via jsDelivr flat index.");
  }
  if (url.pathname === "/files/jsdelivr-down-readme@1.0.0/README.md")
    return send({}, 503);
  if (path.startsWith("/files/")) return send({}, 404);
  if (path.startsWith("/package-index/")) {
    if (url.search !== "?structure=flat") return send({}, 400);
    if (url.pathname === "/package-index/lowercase-readme@1.0.0")
      return send({
        files: [
          { name: "/docs/README.md" },
          { name: "/README.png" },
          { name: "/readme.md" },
        ],
      });
    if (url.pathname === "/package-index/jsdelivr-down-readme@1.0.0")
      return send({}, 503);
    return send({ files: [{ name: "/index.js" }] });
  }
  if (path === "/health") return send(true);
  if (path === "/requests") return send(Object.fromEntries(requests));
  requests.set(req.url, (requests.get(req.url) || 0) + 1);
  if (path.startsWith("/head-only-"))
    return send({}, req.method === "HEAD" ? 200 : 405);
  if (url.pathname === "/file-index/jsdelivr-down-readme@1.0.0/readme.md") {
    res.setHeader("Content-Type", "text/markdown");
    return res.end("# Unpkg Fallback\n\nRecovered when jsDelivr failed.");
  }
  if (
    url.pathname === "/file-index/jsdelivr-down-readme@1.0.0/" &&
    url.search === "?meta"
  )
    return send({
      files: [{ path: "/index.js" }, { path: "/readme.md" }],
    });
  if (path.startsWith("/file-index/limit-demo"))
    return send({ files: [{ path: "/" + "z".repeat(524288) }] });
  if (path.startsWith("/file-index/type-outage")) return send({}, 503);
  if (path === "/file-index/declared-unconfirmed@1.0.0/" && url.search === "?meta")
    return send({
      files: [
        { path: "/dist/esm.js" },
        { path: "/dist/index.d.ts" },
      ],
    });
  if (path.startsWith("/file-index/") && url.search === "?meta")
    return send({
      files: [
        { path: path.includes("history-tool") ? "/index.d.ts" : "/index.js" },
      ],
    });
  if (path.startsWith("/file-index/")) return send({}, 404);
  if (path.startsWith("/@types/") && path.endsWith("/latest")) {
    if (path === "/@types/community-demo/latest")
      return send({ name: "@types/community-demo", version: "2.0.1" });
    return send({}, 404);
  }
  if (path === "/huge-manifest") {
    if (!req.headers.accept?.includes("install-v1"))
      return send({ padding: "X".repeat(16 * 1024 * 1024) });
    return send({
      "dist-tags": { latest: "2.0.0" },
      versions: { "1.0.0": {}, "2.0.0": {} },
    });
  }
  if (path === "/huge-manifest/2.0.0")
    return send({
      name: "huge-manifest",
      version: "2.0.0",
      description: "Pinned overview survived the archive limit.",
      readme: "# Version-pinned documentation",
      dependencies: { dep: "^1" },
    });
  if (path.startsWith("/archive-fixture")) {
    const [, name, version] = path.split("/");
    const manifest = (i) => ({
      dependencies: { "old-lib": "1." + i + "." + "1".repeat(18000) },
    });
    if (version) return send(manifest(Number(version.split(".")[1])));
    const versions = Object.fromEntries(
      Array.from({ length: 105 }, (_, i) => ["1." + i + ".0", manifest(i)]),
    );
    return send({
      "dist-tags": { latest: "1.104.0" },
      versions,
      readme: "# " + name,
    });
  }
  if (path === "/docsify-cli")
    return send({
      "dist-tags": { latest: "1.0.0" },
      versions: {
        "1.0.0": {
          author: {
            name: "https://github.com/docsifyjs/docsify-cli/graphs/contributors",
            email: "publisher@example.org",
          },
          _npmUser: { name: "sy-records", email: "publisher@example.org" },
          description: "Serve documentation from the command line.",
          funding: [
            "https://github.com/sponsors/example",
            { url: "https://opencollective.com/example" },
          ],
          scripts: {
            postinstall: "node finish.js",
            test: "node tests.js",
            preinstall: "node prepare.js",
          },
          bin: { docsify: "./bin/docsify" },
        },
      },
      maintainers: [{ name: "sy-records" }],
      readme: [
        "# docsify-cli",
        "[Usage](#usage)",
        "## Usage",
        "[Read about **React**](https://npmjs.com/package/react?activeTab=readme)",
        '<a href="https://www.npmjs.com/package/@demo/tool?activeTab=dependencies"><img src="/mark.svg" alt="Tool dependencies"></a>',
        "[Pinned release](https://npmjs.com/package/react/v/18.3.1)",
      ].join("\n\n"),
    });
  if (path === "/postcss/8.5.34")
    return send({
      author: { name: "Andrey Sitnik", email: "author@example.org" },
    });
  if (path === "/portrait-demo")
    return send({
      "dist-tags": { latest: "1.0.0" },
      versions: {
        "1.0.0": {
          funding: "https://github.com/sponsors/example",
          author: { name: "A. Publisher", email: "same@example.org" },
          _npmUser: { name: "first", email: "same@example.org" },
          license: "MIT",
        },
      },
      maintainers: [
        "first",
        "second",
        "third",
        "fourth",
        "fifth",
        "sixth",
        "seventh",
      ].map((name) => ({ name })),
      readme: "# Portraits",
    });
  if (path === "/community-demo/1.0.0")
    return send({ name: "community-demo", version: "1.0.0", main: "index.js" });
  if (/^\/history-tool[^/]*\/2\.0\.0$/.test(path))
    return send({
      name: path.split("/")[1],
      version: "2.0.0",
      types: "index.d.ts",
    });
  if (path.startsWith("/history-tool")) {
    const versions = {
      "1.0.0": { dependencies: { original: "^1" } },
      "1.1.0-beta.1": { peerDependencies: { preview: "*" } },
      "2.0.0": {
        dependencies: { replacement: "^2" },
        license: "Apache-2.0",
        bin: { one: "a.js", two: "b.js" },
      },
    };
    return send({
      "dist-tags": { latest: "2.0.0" },
      versions,
      readme: "# History",
      time: {
        created: "2020-01-01T00:00:00Z",
        "1.0.0": "2020-01-02T00:00:00Z",
        "1.1.0-beta.1": "2020-06-01T00:00:00Z",
        "2.0.0": "2021-01-01T00:00:00Z",
      },
    });
  }
  if (path.includes("absent")) return send({}, 404);
  if (path.includes("unavailable")) return send({}, 503);
  if (path.startsWith("/-/package/") && path.endsWith("/dist-tags"))
    return send({ latest: path.includes("history-tool") ? "2.0.0" : "1.0.0" });
  if (path === "/-/v1/search") {
    const term = url.searchParams.get("text");
    if (
      url.searchParams.get("size") === "1" &&
      term.startsWith("maintainer:")
    ) {
      const user = term.slice("maintainer:".length);
      if (user.startsWith("offline-user")) return send({}, 503);
      const verified =
        ["owner", "demo"].includes(user) || user.startsWith("collision-");
      return send({
        total: verified ? 1 : 0,
        objects: verified
          ? [{ package: { name: "demo", maintainers: [{ username: user }] } }]
          : [],
      });
    }
    if (!term.startsWith("maintainer:")) {
      if (term === "@owner") return send({ total: 0, objects: [] });
      if (term === "heroicons-html")
        return send({
          total: 2,
          objects: [
            {
              package: {
                name: "@heroicons/react",
                description:
                  '<p align="center">   <a href="https://heroicons.com" target="_blank">     <picture>       <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/tailwindlabs/heroicons/HEAD/.github/logo-dark.svg">       <source media="(pref',
              },
            },
            {
              package: {
                name: "heroicons-wrapped",
                description:
                  '<p align="center">Hand-crafted SVG &amp; icon helpers</p>',
              },
            },
          ],
        });
      if (term.startsWith("collision-")) {
        const names = [
          "related",
          term + "-tools",
          term,
          "other",
          "other",
          "p4",
          "p5",
          "p6",
          "p7",
        ];
        return send({
          total: names.length,
          objects: names.map((name) => ({ package: { name } })),
        });
      }
      const offset = Number(url.searchParams.get("from"));
      const packages = Array.from({ length: 23 }, (_, i) => ({
        package: { name: "keyword-" + i, description: term },
      }));
      return send({
        total: packages.length,
        objects: packages.slice(offset, offset + 20),
      });
    }
    const user = term.slice("maintainer:".length);
    if (["bench-large", "bench-5000", "throttled-portfolio"].includes(user)) {
      const total = {
        "bench-large": 1072,
        "bench-5000": 5000,
        "throttled-portfolio": 3123,
      }[user];
      const from = Number(url.searchParams.get("from"));
      if (
        user === "throttled-portfolio" &&
        from === 2500 &&
        requests.get(req.url) <= 3
      ) {
        res.setHeader("Retry-After", "0");
        return send({}, 429);
      }
      return send({
        total,
        objects: Array.from(
          { length: Math.min(250, total - from) },
          (_, i) => ({
            package: {
              name: (i + from < 29 ? "@bench/" : "") + user + "-" + (from + i),
            },
            downloads: { monthly: 100 },
          }),
        ),
      });
    }
    if (user === "ai" || user === "co-maintainer") {
      const maintainers = [
        { username: "ai", email: "author@example.org" },
        { username: "co-maintainer", email: "other@example.org" },
      ];
      return send({
        total: 2,
        objects: [
          {
            package: { name: "other", version: "2.0.0", maintainers },
            downloads: { monthly: 10 },
          },
          {
            package: { name: "postcss", version: "8.5.34", maintainers },
            downloads: { monthly: 500 },
          },
        ],
      });
    }
    if (user === "tier-demo")
      return send({
        total: 2,
        objects: [
          { package: { name: "demo" }, downloads: { monthly: 80_000 } },
          { package: { name: "@team/other" }, downloads: { monthly: 20_000 } },
        ],
      });
    if (user === "sort-example")
      return send({
        total: 3,
        objects: [
          {
            package: {
              name: "zebra",
              version: "2.0.0",
              date: "2025-01-01T00:00:00Z",
            },
          },
          { package: { name: "alpha" } },
          {
            package: {
              name: "middle",
              version: "3.0.0",
              date: "2026-01-01T00:00:00Z",
            },
          },
        ],
      });

    if (user.startsWith("first-load-")) {
      const names = Array.from({ length: 129 }, (_, i) =>
        i < 27 ? user + "-" + i : "@" + user + "/pkg-" + i,
      );
      return send({
        total: names.length,
        objects: names.map((name) => ({ package: { name } })),
      });
    }
    if (user.startsWith("cohort-")) {
      const names = Array.from({ length: 130 }, (_, i) => user + "-" + i);
      names.push("@demo/scoped");
      return send({
        total: names.length,
        objects: names.map((name) => ({ package: { name } })),
      });
    }
    const names =
      user === "twig-example"
        ? Object.keys(twigDownloads)
        : user === "annual-example"
          ? ["bower"]
          : user === "badcounts"
            ? ["fail-point"]
            : user === "many"
              ? Array.from({ length: 251 }, (_, i) => "item-" + i)
              : user === "scoped"
                ? ["@demo/tool"]
                : user === "none"
                  ? []
                  : ["demo", "@demo/tool"];
    const offset = Number(url.searchParams.get("from"));
    return send({
      total: names.length,
      objects: names
        .slice(offset, offset + 250)
        .map((name) => ({ package: { name } })),
    });
  }
  if (/^\/downloads\/(range|point)\/[^/]+\/cohort-/.test(path)) {
    const [, , op, period, group] = path.split("/");
    const names = group.split(",");
    // A package that spikes on the last day enters the daily and weekly top 50.
    const lastDay = "2026-12-31";
    const span = {
      "last-day": 1,
      "last-week": 7,
      "last-month": 30,
      "last-year": 365,
    };
    const end = Date.parse(
      period.includes(":") ? period.split(":")[1] : lastDay,
    );
    const start = period.includes(":")
      ? Date.parse(period.split(":")[0])
      : end - (span[period] - 1) * 86_400_000;
    if (
      op === "point" &&
      names[0].endsWith("-128") &&
      (names[0].includes("failed")
        ? requests.get(req.url) <= 3
        : requests.get(req.url) === 1)
    ) {
      if (period === "last-year" && !names[0].includes("failed")) {
        res.setHeader("Retry-After", "0");
        return send({}, 429);
      }
      return send({}, 503);
    }
    const day = (ms) => new Date(ms).toISOString().slice(0, 10);
    const result = names.map((name) => {
      const index = Number(name.split("-").at(-1));
      const rows = [];
      for (let t = start; t <= end; t += 86_400_000)
        rows.push({
          day: day(t),
          downloads: index + 1 + (index === 0 && day(t) === lastDay ? 1200 : 0),
        });
      return [
        name,
        {
          start: day(start),
          end: day(end),
          downloads:
            op === "range" ? rows : rows.reduce((n, r) => n + r.downloads, 0),
        },
      ];
    });
    return send(Object.fromEntries(result));
  }
  if (path.startsWith("/downloads/range/")) {
    const names = path.slice(path.lastIndexOf("/") + 1).split(",");
    const period = path.split("/")[3];
    if (period === "last-month" && requests.get(req.url) === 1) {
      const failure = names[0].match(/^outage-(404|429|503|timeout|invalid)-/);
      if (failure) {
        if (failure[1] === "timeout")
          await new Promise((r) => setTimeout(r, 2000));
        else if (failure[1] === "invalid")
          return send({
            start: "2026-00-01",
            end: series[2].day,
            downloads: series,
          });
        else {
          res.setHeader("Retry-After", "0");
          return send({}, Number(failure[1]));
        }
      }
    }
    if (names[0] === "gap" || names[0] === "duplicate")
      return send({
        start: series[0].day,
        end: series[2].day,
        downloads:
          names[0] === "gap" ? [series[0], series[2]] : [...series, series[1]],
      });
    const days = histories[names[0]];
    if (days) {
      const selection = period.includes(":")
        ? days.filter(
            (d) => d.day >= period.slice(0, 10) && d.day <= period.slice(11),
          )
        : days.slice(
            -(
              {
                "last-month": 30,
                "last-day": 1,
                "last-week": 7,
                "last-year": 365,
              }[period] ?? 30
            ),
          );
      return send({
        downloads: selection,
        start: selection[0]?.day,
        end: selection.at(-1)?.day,
      });
    }
    const selected = period === "last-day" ? series.slice(-1) : series;
    const range = {
      start: selected[0].day,
      end: selected.at(-1).day,
      downloads: selected,
    };
    return send(
      names.length === 1
        ? range
        : Object.fromEntries(names.map((name) => [name, range])),
    );
  }
  if (path.startsWith("/downloads/point/")) {
    if (path.endsWith("/last-year/bower")) {
      const days = histories.bower;
      return send({
        start: days[0].day,
        end: days.at(-1).day,
        downloads: days.reduce((sum, d) => sum + d.downloads, 0),
      });
    }
    if (path.endsWith("/fail-point")) return send({}, 503);
    const names = path.split("/").pop().split(",");
    if (
      names[0].startsWith("first-load-timeout-") &&
      requests.get(req.url) === 1
    )
      return; // Leave this request pending until the caller aborts it.
    if (names[0].startsWith("first-load-busy-") && requests.get(req.url) <= 2)
      return send({}, 503);
    const start = path.includes("/last-day/") ? "2026-01-03" : "2026-01-01";
    return send(
      names.length === 1
        ? { downloads: 60, start, end: "2026-01-03" }
        : Object.fromEntries(
            names.map((n) => [
              n,
              {
                downloads: names[0] === "twig" ? twigDownloads[n] : 60,
                start,
                end: "2026-01-03",
              },
            ]),
          ),
    );
  }
  const fixture = examples.manifests[path.slice(1)];
  if (path === "/react")
    return send({
      "dist-tags": { latest: "19.3.1" },
      versions: {
        "0.0.1": { dependencies: { "legacy-dep": "^0.1.0" } },
        "18.3.1": { dependencies: { "loose-envify": "^1.1.0" } },
        "19.1.10": { dependencies: { "loose-envify": "^1.1.0" } },
        "19.3.0": { dependencies: { "loose-envify": "^1.1.0" } },
        "19.3.1-rc.2": { dependencies: { "loose-envify": "^1.1.0" } },
        "19.3.1-rc.10": { dependencies: { "loose-envify": "^1.1.0" } },
        "19.3.1": {
          description: "React is a JavaScript library for building user interfaces.",
          dependencies: { "loose-envify": "^1.1.0" },
        },
      },
      time: {
        created: "2011-10-26T17:46:21.942Z",
        "0.0.1": "2011-10-26T17:46:21.942Z",
        "18.3.1": "2024-04-26T17:00:00.000Z",
        "19.3.0": "2026-09-01T10:00:00.000Z",
        "19.3.1-rc.2": "2026-10-01T10:00:00.000Z",
        "19.3.1-rc.10": "2026-10-05T10:00:00.000Z",
        "19.3.1": "2026-10-14T10:00:00.000Z",
        "19.1.10": "2026-10-14T10:15:00.000Z",
      },
      readme: "# React\n\nReact is a JavaScript library for building user interfaces.",
    });
  if (path === "/@heroicons/react")
    return send({
      "dist-tags": { latest: "2.2.0" },
      description:
        '<p align="center">   <a href="https://heroicons.com" target="_blank">     <picture>       <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/tailwindlabs/heroicons/HEAD/.github/logo-dark.svg">       <source media="(pref',
      versions: {
        "2.2.0": {
          description:
            '<p align="center">   <a href="https://heroicons.com" target="_blank">     <picture>       <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/tailwindlabs/heroicons/HEAD/.github/logo-dark.svg">       <source media="(pref',
        },
      },
      readme: "# Heroicons\n\nBeautiful hand-crafted SVG icons.",
    });
  if (path === "/declared-unconfirmed")
    return send({
      "dist-tags": { latest: "1.0.0" },
      versions: {
        "1.0.0": {
          types: "./dist/index.d.ts",
          exports: { import: "./dist/esm.js" },
        },
      },
      readme: "# Declared Unconfirmed",
    });
  if (path === "/canary-only")
    return send({
      "dist-tags": { canary: "2.0.0-canary.1" },
      versions: {
        "2.0.0-canary.1": {
          description: "Canary-only release",
          repository: "github:demo/canary-pkg",
        },
      },
      readme: "# Canary Only",
    });
  if (path === "/large-readme-preview")
    return send({
      "dist-tags": { latest: "1.0.0" },
      versions: { "1.0.0": {} },
      readme: "<em>Preview</em>\n" + "Documentation. ".repeat(3000),
    });
  if (fixture)
    return send({
      "dist-tags": { latest: fixture.version },
      versions: { [fixture.version]: fixture },
      readme: path === "/@angular/material" ? undefined : "# " + path.slice(1),
    });
  return send({
    "dist-tags": { latest: "1.0.0" },
    versions: {
      "1.0.0":
        path === "/vite"
          ? {
              _npmUser: {
                name: "GitHub Actions",
                trustedPublisher: { id: "github" },
              },
              maintainers: [{ name: "vitebot" }],
              dependencies: Object.fromEntries(
                Array.from({ length: 225 }, (_, i) => [
                  "runtime-" + String(i).padStart(3, "0"),
                  "^2",
                ]),
              ),
              peerDependencies: {
                "@demo/tool": "4",
                a: "1",
                ...Object.fromEntries(
                  Array.from({ length: 18 }, (_, i) => ["peer-" + i, "2"]),
                ),
              },
              peerDependenciesMeta: { a: { optional: true } },
              devDependencies: { ignored: "1" },
            }
          : {
              _npmUser: { name: "owner" },
              maintainers: [{ name: "owner" }],
              dependencies: path.startsWith("/outage-")
                ? { tslib: "^2" }
                : undefined,
            },
    },
    repository: {
      url: "git+https://github.com/demo/project.git",
      directory: path === "/typescript" ? "packages/compiler" : undefined,
    },
    homepage: "https://example.org",
    readme:
      path === "/typescript" ||
      path === "/missing-readme" ||
      path === "/lowercase-readme" ||
      path === "/jsdelivr-down-readme"
        ? ""
        : "# Usage\n\nPackage documentation.\n\n```js\nconst total = 60;\n```\n\n![Example](media/demo.png)",
  });
});
server.on("connect", (_req, socket) =>
  socket.end("HTTP/1.1 403 Forbidden\r\n\r\n"),
);
server.listen(Number(process.env.FIXTURE_PORT ?? 4391), "127.0.0.1", () =>
  process.send?.({ port: server.address().port }),
);
