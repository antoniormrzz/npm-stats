// Exercise the actual build in a fresh local workerd and its Cache API.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import sharp from "sharp";

const registry = fork(new URL("./registry.mjs", import.meta.url), [], {
  env: { ...process.env, FIXTURE_PORT: "0" },
  stdio: ["ignore", "ignore", "inherit", "ipc"],
});
const reads = [];
registry.on("message", (m) => {
  if (m.read) reads.push(m.read);
});
const persistence = await mkdtemp(join(tmpdir(), "npmstats-cache-"));
let worker;
try {
  const [{ port }] = await once(registry, "message");
  const api = "http://127.0.0.1:" + port;
  const directory = resolve("dist-worker/server");
  const config = JSON.parse(
    await readFile(join(directory, "wrangler.json"), "utf8"),
  );
  const files = (await readdir(directory, { recursive: true })).filter(
    (f) =>
      f !== config.main && !f.startsWith(".") && /\.(?:m?js|wasm)$/.test(f),
  );
  const modules = await Promise.all(
    [config.main, ...files].map(async (file) => ({
      path: join(directory, file),
      type: file.endsWith(".wasm") ? "CompiledWasm" : "ESModule",
      contents: await readFile(join(directory, file)),
    })),
  );
  const workerConfig = {
    name: config.name,
    compatibilityDate: config.compatibility_date,
    compatibilityFlags: config.compatibility_flags,
    resourcePersistencePath: persistence,
    modulesRoot: directory,
    modules,
    cf: false,
    ratelimits: Object.fromEntries(
      config.ratelimits.map(({ name, namespace_id, simple }) => [
        name,
        { namespace_id, simple },
      ]),
    ),
    assets: {
      routerConfig: { has_user_worker: true },
      directory: resolve(directory, config.assets.directory),
      binding: config.assets.binding,
    },
    bindings: {
      NPMSTATS_REGISTRY: api,
      NPMSTATS_DOWNLOADS: api,
      NPMSTATS_FILE_INDEX: api + "/file-index",
      NPMSTATS_PACKAGE_CDN: api + "/files",
      NPMSTATS_PACKAGE_INDEX: api + "/package-index",
    },
  };
  const options = convertV4MiniflareOptions(workerConfig);
  worker = new Miniflare(options);
  const fetchPage = (path, init) =>
    worker.dispatchFetch(new URL(path, "https://www.npmstats.info").href, init);
  const get = async (path, init) => {
    const r = await fetchPage(path, init);
    assert.equal(r.status, 200, path + " returned " + r.status);
    return r;
  };
  for (const [name, version, label] of [
    ["history-tool", "2.0.0", "Bundled types"],
    ["community-demo", "1.0.0", "Community types"],
  ]) {
    const evidence = await (
      await get("/api/types?" + new URLSearchParams({ name, version }))
    ).json();
    assert.equal(evidence.label, label);
    if (name === "community-demo")
      assert.equal(evidence.community, "@types/community-demo");
  }
  const suggestions = await (
    await get("/api/search?q=collision-worker")
  ).json();
  assert.equal(suggestions.user, "collision-worker");
  assert.equal(suggestions.packages[0], "collision-worker");
  assert.equal(suggestions.partial, false);
  const home = await get("/");
  assert.equal(home.headers.get("x-content-type-options"), "nosniff");
  assert.equal(home.headers.get("x-frame-options"), "DENY");
  assert.match(
    home.headers.get("content-security-policy"),
    /frame-ancestors 'none'/,
  );
  assert.match(home.headers.get("strict-transport-security"), /max-age=/);
  const html = await home.text();
  assert.match(
    home.headers.get("content-security-policy"),
    /script-src [^;,]*'sha256-/,
  );
  assert.doesNotMatch(html, /googletagmanager\.com/);
  assert.match(
    home.headers.get("content-security-policy"),
    /connect-src [^;,]*https:\/\/cloudflareinsights\.com/,
  );
  const beforePost = reads.length;
  const post = await fetchPage("/package/history-tool", { method: "POST" });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET, HEAD");
  assert.equal(post.headers.get("cache-control"), "no-store");
  assert.equal(reads.length, beforePost);
  const beforeAsset = reads.length;
  const sitemap = await get("/sitemap.xml");
  assert.match(await sitemap.text(), /<urlset/);
  assert.equal(sitemap.headers.get("x-content-type-options"), "nosniff");
  assert.equal(sitemap.headers.has("server-timing"), false);
  assert.equal(reads.length, beforeAsset);
  const largePackage = await (await get("/package/huge-manifest")).text();
  assert.match(largePackage, /Pinned overview survived the archive limit/);
  const hit = async (path) => {
    for (let i = 0; i < 25; i++) {
      const res = await get(path);
      const served = res.headers
        .get("server-timing")
        ?.includes('edge-cache;desc="HIT"');
      await res.arrayBuffer();
      if (served) return;
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.fail("No edge cache hit for " + path);
  };
  await hit("/api/types?version=2.0.0&name=history-tool");
  const unknown = await get("/api/types?name=type-outage&version=1.0.0");
  assert.equal((await unknown.json()).label, "Unknown");
  assert.equal(unknown.headers.get("cache-control"), "no-store");
  const path = "/package/history-tool?period=last-week";
  const pages = await Promise.all(
    Array.from({ length: 8 }, async () => (await get(path)).text()),
  );
  assert.equal(
    reads.filter((path) => path === "/history-tool").length,
    1,
    "single-isolate cold burst should share a completed edge write",
  );
  assert.equal(
    reads.filter((path) => path === "/downloads/range/last-week/history-tool")
      .length,
    1,
  );
  assert(
    pages.every(
      (text) => text.includes("history-tool") && text.includes("Weekly"),
    ),
  );
  await hit(path);
  const ga = await fetchPage(path, {
    headers: { Cookie: "_ga=GA1.1.123.456; _ga_TEST=GS2.1.789" },
  });
  assert.match(ga.headers.get("server-timing") ?? "", /edge-cache/);
  await ga.arrayBuffer();
  const cookiePage = await fetchPage(path, {
    headers: { Cookie: "session=test", "Cache-Control": "no-cache" },
  });
  assert.match(cookiePage.headers.get("server-timing") ?? "", /edge-cache/);
  await cookiePage.arrayBuffer();
  const authPage = await fetchPage(path, {
    headers: { Authorization: "Bearer test" },
  });
  assert.equal(authPage.headers.get("cache-control"), "no-store");
  await authPage.arrayBuffer();
  await hit("/api/search?q=collision-worker");
  const compareImg = await get("/share/compare.png?a=react&b=vue&mode=growth");
  assert.equal(compareImg.headers.get("content-type"), "image/png");
  assert.match(compareImg.headers.get("cache-control") ?? "", /s-maxage=[1-9]/);
  await compareImg.arrayBuffer();
  await hit("/share/compare.png?b=vue&a=react&mode=growth");
  const historical = "/package/history-tool?period=last-month&depVersion=1.0.0";
  const dated = await (await get(historical)).text();
  assert(dated.includes("Monthly") && dated.includes("original"));
  await hit(historical);
  const latestPage = await (
    await get("/package/history-tool?period=last-month&depVersion=2.0.0")
  ).text();
  assert(latestPage.includes("replacement") && latestPage !== dated);
  const releases = "/api/releases?name=history-tool&version=";
  const first = await (await get(releases + "1.0.0")).json();
  await hit("/api/releases?version=1.0.0&name=history-tool");
  const latest = await (await get(releases + "2.0.0")).json();
  assert.equal(first.version, "1.0.0");
  assert.equal(latest.version, "2.0.0");
  for (const [kind, name] of [
    ["package", "history-tool"],
    ["user", "ai"],
  ]) {
    const images = [];
    for (const period of ["last-week", "last-month"]) {
      const path =
        "/share/" + kind + ".png?" + new URLSearchParams({ name, period });
      const response = await get(path);
      assert.equal(response.headers.get("content-type"), "image/png");
      const bytes = Buffer.from(await response.arrayBuffer());
      if (period === "last-week" && process.env.WORKER_PREVIEW_DIR)
        await writeFile(
          join(process.env.WORKER_PREVIEW_DIR, kind + ".png"),
          bytes,
        );
      const image = sharp(bytes);
      const { width, height, format } = await image.metadata();
      assert.deepEqual([width, height, format], [1200, 630, "png"]);
      // The title band only contains text against a dark background.
      const title = await image
        .extract({ left: 64, top: 135, width: 1050, height: 95 })
        .removeAlpha()
        .raw()
        .toBuffer();
      let ink = 0;
      for (let i = 0; i < title.length; i += 3)
        if (title[i] > 175 && title[i + 1] > 175 && title[i + 2] > 175) ink++;
      assert(ink > 500, kind + " title should have visible glyphs");
      images.push(bytes);
      await hit(path);
    }
    assert(!images[0].equals(images[1]), "Period-specific PNGs must differ");
  }
  const beforeBadNames = reads.length;
  for (const route of ["/user/", "/package/"]) {
    const bad = await fetchPage(route + "x".repeat(215));
    assert.equal(bad.status, 404);
    await bad.arrayBuffer();
  }
  assert.equal(reads.length, beforeBadNames);
  const beforePreview = reads.length;
  await (await get("/share/package.png?name=preview-only")).arrayBuffer();
  assert.deepEqual(reads.slice(beforePreview).sort(), [
    "/-/package/preview-only/dist-tags",
    "/downloads/range/last-month/preview-only",
  ]);
  const beforeProfile = reads.length;
  await (await get("/user/bench-5000")).text();
  const cold = reads.slice(beforeProfile);
  assert.equal(cold.filter((p) => p.startsWith("/-/v1/search?")).length, 20);
  assert.equal(
    cold.filter((p) => p.startsWith("/downloads/point/")).length,
    39,
  );
  assert.equal(cold.length, 59);
  await hit("/user/bench-5000");
  await worker.dispose();
  worker = new Miniflare(options);
  const afterRestart = reads.length;
  const head = await fetchPage("/user/bench-5000", { method: "HEAD" });
  assert.equal(await head.text(), "");
  assert.match(
    head.headers.get("server-timing") ?? "",
    /edge-cache;desc="HIT"/,
  );
  const secondPage = await (
    await get("/user/bench-5000?page=2&sort=downloads")
  ).text();
  assert.match(secondPage, /4971 measured/);
  assert.deepEqual(
    reads.slice(afterRestart),
    [],
    "a different profile URL on a fresh isolate should reuse listing and counts",
  );
  await (await get("/user/bench-5000?period=last-week")).text();
  assert.equal(reads.length - afterRestart, 39);
  assert(
    reads
      .slice(afterRestart)
      .every((p) => p.startsWith("/downloads/point/last-week/")),
  );
  console.log(
    "5,000-package profile upstream reads: cold 59; fresh isolate, different sort/page 0; new period 39.",
  );
  const firstVisit = await (
    await get("/user/first-load-timeout-worker")
  ).text();
  assert.match(firstVisit, /1,620/);
  assert.match(firstVisit, /Export top 27 CSV/);
  const limited = await fetchPage("/user/throttled-portfolio");
  assert.equal(limited.status, 502);
  assert.equal(limited.headers.get("cache-control"), "no-store");
  assert.doesNotMatch(await limited.text(), /Export top/);
  await worker.dispose();
  worker = new Miniflare(options);
  const resume = reads.length;
  const recovered = await (await get("/user/throttled-portfolio")).text();
  assert.match(recovered, /3094 measured/);
  assert.deepEqual(
    reads
      .slice(resume)
      .filter((p) => p.startsWith("/-/v1/search?"))
      .map((p) => Number(new URLSearchParams(p.split("?")[1]).get("from"))),
    [2500, 2750, 3000],
    "resume the npm listing after cooldown without refetching completed pages",
  );
  const sum = (values) => values.reduce((n, v) => n + v.length, 0);
  console.log(
    "Worker modules:",
    sum(modules.map((m) => m.contents)),
    "bytes,",
    sum(modules.map((b) => gzipSync(b.contents))),
    "bytes individually gzipped.",
  );
  console.log(
    "Verified Worker PNGs, both type badges, analytics, concurrent HTML and edge cache variants.",
  );
  await worker.dispose();
  const limitedOptions = convertV4MiniflareOptions({
    ...workerConfig,
    ratelimits: {
      DYNAMIC_REQUESTS: {
        namespace_id: "1002",
        simple: { limit: 3, period: 60 },
      },
      COMPARE_REQUESTS: {
        namespace_id: "1004",
        simple: { limit: 1, period: 10 },
      },
      SHARE_REQUESTS: {
        namespace_id: "1006",
        simple: { limit: 1, period: 60 },
      },
    },
  });
  worker = new Miniflare(limitedOptions);
  const uncachedRead = { headers: { Authorization: "Bearer test" } };
  await (await get("/about")).text();
  await hit("/about");
  await (await get("/compare?a=react", uncachedRead)).text();
  const compareLimited = await fetchPage("/compare?a=vue", uncachedRead);
  assert.equal(compareLimited.status, 429);
  assert.equal(compareLimited.headers.get("retry-after"), "10");
  assert.equal(compareLimited.headers.get("cache-control"), "no-store");
  await (await get("/share/package.png?name=react", uncachedRead)).arrayBuffer();
  const shareLimited = await fetchPage(
    "/share/package.png?name=vue",
    uncachedRead,
  );
  assert.equal(shareLimited.status, 429);
  assert.equal(shareLimited.headers.get("retry-after"), "60");
  assert.equal(shareLimited.headers.get("cache-control"), "no-store");
  const beforeLimit = reads.length;
  const overLimit = await fetchPage("/api/search?q=history", uncachedRead);
  assert.equal(overLimit.status, 429);
  assert.equal(overLimit.headers.get("cache-control"), "no-store");
  assert.equal(overLimit.headers.get("retry-after"), "60");
  assert.equal(reads.length, beforeLimit);
  await hit("/about");
} finally {
  try {
    await worker?.dispose();
    await rm(persistence, { recursive: true, force: true });
  } finally {
    if (registry.exitCode === null && registry.signalCode === null) {
      const exit = once(registry, "exit");
      registry.kill();
      await exit;
    }
  }
}
