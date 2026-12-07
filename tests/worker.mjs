// Exercise the actual build in a fresh local workerd and its Cache API.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { unstable_dev } from "wrangler";
import sharp from "sharp";

const registry = fork(new URL("./registry.mjs", import.meta.url), [], {
  env: { ...process.env, FIXTURE_PORT: "0" },
  stdio: ["ignore", "ignore", "inherit", "ipc"],
});
const reads = [];
registry.on("message", (m) => {
  if (m.read) reads.push(m.read);
});
let worker;
try {
  const [{ port }] = await once(registry, "message");
  const api = "http://127.0.0.1:" + port;
  worker = await unstable_dev("dist-worker/server/entry.mjs", {
    config: "dist-worker/server/wrangler.json",
    local: true,
    persist: false,
    port: 0,
    experimental: {
      disableExperimentalWarning: true,
      watch: false,
      disableDevRegistry: true,
    },
    vars: {
      GOOGLE_ANALYTICS_ID: "G-WORKERTEST",
      NPMSTATS_REGISTRY: api,
      NPMSTATS_DOWNLOADS: api,
      NPMSTATS_FILE_INDEX: api + "/file-index",
      NPMSTATS_PACKAGE_CDN: api + "/files",
    },
  });
  const get = async (path) => {
    const r = await worker.fetch(path);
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
  const html = await (await get("/")).text();
  assert.match(html, /googletagmanager\.com\/gtag\/js\?id=G-WORKERTEST/);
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
  const ga = await worker.fetch(path, {
    headers: { Cookie: "_ga=GA1.1.123.456; _ga_TEST=GS2.1.789" },
  });
  assert.match(ga.headers.get("server-timing") ?? "", /edge-cache/);
  await ga.arrayBuffer();
  const privatePage = await worker.fetch(path, {
    headers: { Cookie: "session=test" },
  });
  assert.equal(privatePage.headers.get("cache-control"), "no-store");
  await privatePage.arrayBuffer();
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
  const directory = "dist-worker/server";
  const files = (await readdir(directory, { recursive: true })).filter(
    (f) => !f.startsWith(".") && /\.(?:m?js|wasm)$/.test(f),
  );
  const modules = await Promise.all(
    files.map((f) => readFile(join(directory, f))),
  );
  const sum = (values) => values.reduce((n, v) => n + v.length, 0);
  console.log(
    "Worker modules:",
    sum(modules),
    "bytes,",
    sum(modules.map((b) => gzipSync(b))),
    "bytes individually gzipped.",
  );
  console.log(
    "Verified Worker PNGs, both type badges, analytics, concurrent HTML and edge cache variants.",
  );
} finally {
  try {
    await worker?.stop();
  } finally {
    if (registry.exitCode === null && registry.signalCode === null) {
      const exit = once(registry, "exit");
      registry.kill();
      await exit;
    }
  }
}
