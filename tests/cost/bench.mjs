// Run sequentially so CPU deltas belong to the named scenario. No Cloudflare account needed.
import { fork } from "node:child_process";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
const children = new Set(),
  results = [],
  reads = [];
let browser;
async function start(file, env) {
  const child = fork(new URL(file, import.meta.url), [], {
    env: { ...process.env, ...env },
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  children.add(child);
  const port = await new Promise((resolve, reject) => {
    child.once("exit", (code) =>
      reject(Error("Fixture or server exited: " + code)),
    );
    child.once("error", reject);
    child.once("message", (m) => resolve(m.port));
  });
  return { child, origin: "http://127.0.0.1:" + port };
}
async function stop(child) {
  if (!children.delete(child) || child.exitCode !== null) return;
  const exit = once(child, "exit");
  child.kill();
  await exit;
}
async function stats(child, advance = 0) {
  const reply = once(child, "message");
  child.send({ advance });
  return (await reply)[0];
}
const samples = Number(process.env.BENCH_SAMPLES ?? 5);
if (!Number.isInteger(samples) || samples < 1 || samples > 100)
  throw Error("BENCH_SAMPLES must be 1–100");
try {
  const fixture = await start("../registry.mjs", { FIXTURE_PORT: "0" });
  fixture.child.on("message", (m) => {
    if (m.read) reads.push(m);
  });
  const api = fixture.origin;
  const env = {
    ASTRO_NODE_AUTOSTART: "disabled",
    NPMSTATS_REGISTRY: api,
    NPMSTATS_DOWNLOADS: api,
    NPMSTATS_FILE_INDEX: api + "/file-index",
    NPMSTATS_PACKAGE_CDN: api + "/files",
    NPMSTATS_PACKAGE_INDEX: api + "/package-index",
    GOOGLE_ANALYTICS_ID: "",
  };
  let app;
  async function restart() {
    if (app) await stop(app.child);
    app = await start("server.mjs", env);
  }
  async function sample(label, action) {
    const before = await stats(app.child),
      index = reads.length,
      start = performance.now();
    const bytes = await action();
    const ms = performance.now() - start,
      after = await stats(app.child);
    const upstream = reads.slice(index);
    results.push({
      label,
      ms,
      cpuMs: after.cpu - before.cpu,
      peakMiB: after.peakMiB,
      dynamic: after.dynamic - before.dynamic,
      assets: after.assets - before.assets,
      responseBytes: bytes,
      hits: after.hit - before.hit,
      misses: after.miss - before.miss,
      writes: after.write - before.write,
      joined: after.joined - before.joined,
      upstream,
      serverReads: upstream.filter((r) => !r.browser).length,
      browserReads: upstream.filter((r) => r.browser).length,
      upstreamBytes: upstream.reduce((n, r) => n + r.bytes, 0),
    });
  }
  async function get(path, status = 200) {
    const r = await fetch(app.origin + path, { redirect: "manual" });
    if (r.status !== status) throw Error(path + " returned " + r.status);
    return (await r.arrayBuffer()).byteLength;
  }
  const scenarios = {
    home: "/",
    package: "/package/chalk",
    readme: "/package/typescript",
    archive: "/package/archive-fixture",
    scoped: "/package/%40angular%2Fmaterial",
    ai: "/user/ai",
    large: "/user/bench-large",
    largest: "/user/bench-5000",
    compare: "/compare?a=demo&b=vue&c=preact&d=chalk&e=vite&period=last-year",
    png: "/share/user.png?name=ai&period=last-month",
  };
  for (let run = 0; run < samples; run++) {
    for (const [label, path] of Object.entries(scenarios)) {
      await restart();
      await sample(label + " cold", () => get(path));
      await sample(label + " warm", () => get(path));
      if (label === "large") {
        for (const p of ["last-day", "last-week", "last-year"])
          await sample(label + " " + p, () => get(path + "?period=" + p));
        await sample("sort/page", () => get(path + "?page=2&sort=downloads"));
      }
      if (label === "archive")
        await sample("archive slider", () =>
          get("/api/releases?name=archive-fixture&version=1.2.0"),
        );
      if (label === "png")
        await sample("crawler then user", () => get("/user/ai"));
    }
  }
  await restart();
  await sample("25 simultaneous", async () =>
    (
      await Promise.all(
        Array.from({ length: 25 }, () => get("/user/bench-large")),
      )
    ).reduce((a, b) => a + b),
  );
  await stats(app.child, 121 * 60_000);
  await sample("expired portfolio", () => get("/user/bench-large"));
  await restart();
  await sample("cold type API", () =>
    get("/api/types?name=history-tool&version=2.0.0"),
  );
  await sample("warm type API", () =>
    get("/api/types?name=history-tool&version=2.0.0"),
  );
  await sample("cold catalog", () => get("/api/releases?name=history-tool"));
  await sample("warm catalog", () => get("/api/releases?name=history-tool"));
  await restart();
  await sample("scoped-only maintainer", () => get("/user/scoped"));
  await sample("first incomplete statistics", () =>
    get("/package/outage-503-bench"),
  );
  await sample("statistics recovery", () => get("/package/outage-503-bench"));
  await sample("missing package", () => get("/package/absent", 404));
  await sample("repeat miss", () => get("/package/absent", 404));
  for (const period of ["last-day", "last-week", "last-month", "last-year"])
    await sample("package " + period, () =>
      get("/package/demo?period=" + period),
    );
  await sample("human then PNG", () =>
    get("/share/package.png?name=demo&period=last-month"),
  );
  browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
  });
  const page = await browser.newPage();
  await page.route("**/*", (route) =>
    [api, app.origin].includes(new URL(route.request().url()).origin)
      ? route.continue()
      : route.abort(),
  );
  async function settle() {
    await page.waitForLoadState("networkidle");
  }
  await sample("browser hydration", async () => {
    await page.goto(app.origin + "/user/cohort-bench?sort=downloads");
    await settle();
  });
  await sample("browser scroll cards", async () => {
    for (const card of await page.locator(".card-downloads").all()) {
      await card.scrollIntoViewIfNeeded();
      await settle();
    }
  });
  await sample("view counts", async () => {
    await page.getByRole("button", { name: "View counts" }).first().click();
    await page.keyboard.press("Escape");
    await settle();
  });
  await sample("CSV click", async () => {
    await page.getByRole("link", { name: /Export top/ }).click();
    await settle();
  });
  await sample("browser search", async () => {
    await page.goto(app.origin);
    await page.getByRole("searchbox").fill("demo");
    await page.locator("#home-suggestions a").first().waitFor();
    await settle();
  });
  console.table(
    Object.entries(Object.groupBy(results, (r) => r.label)).map(
      ([label, rows]) => {
        const times = rows.map((r) => r.ms).sort((a, b) => a - b),
          avg = (k) =>
            +(rows.reduce((n, r) => n + r[k], 0) / rows.length).toFixed(2);
        return {
          label,
          n: rows.length,
          p50: +times[Math.ceil(times.length * 0.5) - 1].toFixed(1),
          p95: +times[Math.ceil(times.length * 0.95) - 1].toFixed(1),
          cpuMs: avg("cpuMs"),
          SSR: avg("dynamic"),
          serverReads: avg("serverReads"),
          browserReads: avg("browserReads"),
          bytes: avg("upstreamBytes"),
        };
      },
    ),
  );
  if (process.env.BENCH_OUTPUT)
    await writeFile(process.env.BENCH_OUTPUT, JSON.stringify(results));
} finally {
  try {
    await browser?.close();
  } finally {
    await Promise.all([...children].map(stop));
  }
}
