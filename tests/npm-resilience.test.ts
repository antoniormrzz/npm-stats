import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getPreviewVersion,
  publishedReadme,
  registryResponse,
} from "../src/server/npm.ts";
import { verifyTypes } from "../src/server/type-support.ts";

test("verifyTypes shares registryResponse rate-limit backoff in both directions", async (t) => {
  const prevRegistry = process.env.NPMSTATS_REGISTRY;
  const prevFileIndex = process.env.NPMSTATS_FILE_INDEX;
  try {
    // 1. A 429 received inside verifyTypes backs off subsequent registryResponse calls.
    const originA = "https://rate-limit-a.test";
    const indexOrigin = "https://file-index-isolated.test";
    const callsA: string[] = [];
    process.env.NPMSTATS_REGISTRY = originA;
    process.env.NPMSTATS_FILE_INDEX = indexOrigin;

    const mockFetch = t.mock.method(
      globalThis,
      "fetch",
      async (url: URL | string) => {
        const href = typeof url === "string" ? url : url.href;
        callsA.push(href);
        if (href.startsWith(indexOrigin)) {
          return new Response(JSON.stringify({ files: [{ path: "/index.js" }] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response("Too Many Requests", {
          status: 429,
          headers: { "Retry-After": "60" },
        });
      },
    );

    const resultA = await verifyTypes("rate-limited-pkg-a", "1.0.0", {});
    assert.equal(resultA.label, "Unknown");
    assert.equal(
      callsA.filter((u) => u.startsWith(originA)).length,
      1,
    );

    await assert.rejects(
      registryResponse(originA + "/another-pkg", {}),
      /Upstream rate limit/,
    );
    assert.equal(
      callsA.filter((u) => u.startsWith(originA)).length,
      1,
      "registryResponse should not hit an origin already backed off by verifyTypes",
    );

    // 2. A 429 received by registryResponse backs off subsequent verifyTypes calls on the same origin.
    const originB = "https://rate-limit-b.test";
    const callsB: string[] = [];
    process.env.NPMSTATS_REGISTRY = originB;
    mockFetch.mock.mockImplementation(async (url: URL | string) => {
      const href = typeof url === "string" ? url : url.href;
      callsB.push(href);
      if (href.startsWith(indexOrigin)) {
        return new Response(JSON.stringify({ files: [{ path: "/index.js" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("Too Many Requests", {
        status: 429,
        headers: { "Retry-After": "60" },
      });
    });

    await assert.rejects(
      registryResponse(originB + "/seed-pkg", {}),
      /Upstream rate limit/,
    );
    assert.equal(
      callsB.filter((u) => u.startsWith(originB)).length,
      1,
    );

    const resultB = await verifyTypes("rate-limited-pkg-b", "1.0.0", {});
    assert.equal(resultB.label, "Unknown");
    assert.equal(
      callsB.filter((u) => u.startsWith(originB)).length,
      1,
      "verifyTypes should respect an origin already backed off by registryResponse",
    );
    assert.equal(
      callsB.filter((u) => u.startsWith(indexOrigin)).length,
      1,
      "separate file-index origin should remain unaffected by registry backoff",
    );
  } finally {
    if (prevRegistry === undefined) delete process.env.NPMSTATS_REGISTRY;
    else process.env.NPMSTATS_REGISTRY = prevRegistry;
    if (prevFileIndex === undefined) delete process.env.NPMSTATS_FILE_INDEX;
    else process.env.NPMSTATS_FILE_INDEX = prevFileIndex;
  }
});

test("getPreviewVersion falls back when dist-tags omit latest and beta", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    new Response(JSON.stringify({ next: "4.0.0-next.2" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );
  assert.equal(await getPreviewVersion("next-only-preview"), "4.0.0-next.2");
});

test("publishedReadme handles casing/extension anomalies via jsDelivr flat index and falls back to unpkg", async (t) => {
  const prevCdn = process.env.NPMSTATS_PACKAGE_CDN;
  const prevIndex = process.env.NPMSTATS_PACKAGE_INDEX;
  const prevUnpkg = process.env.NPMSTATS_FILE_INDEX;
  const cdn = "https://cdn-readme.test/npm";
  const index = "https://index-readme.test/v1/packages/npm";
  const unpkg = "https://unpkg-readme.test";
  process.env.NPMSTATS_PACKAGE_CDN = cdn;
  process.env.NPMSTATS_PACKAGE_INDEX = index;
  process.env.NPMSTATS_FILE_INDEX = unpkg;

  try {
    const md = (body: string) =>
      new Response(body, {
        status: 200,
        headers: { "Content-Type": "text/markdown" },
      });
    const jsonRes = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      });

    // 1. Scoped package with lowercase readme.md + stale README.md hint + nested/image decoys.
    const calls1: string[] = [];
    const mockFetch = t.mock.method(
      globalThis,
      "fetch",
      async (url: URL | string) => {
        const href = typeof url === "string" ? url : url.href;
        calls1.push(href);
        if (href === `${cdn}/@acme/lower@1.0.0/README.md`)
          return new Response("", { status: 404 });
        if (href === `${index}/@acme/lower@1.0.0?structure=flat`)
          return jsonRes({
            files: [
              { name: "/docs/README.md" },
              { name: "/README.png" },
              { name: "/readme.md" },
            ],
          });
        if (href === `${cdn}/@acme/lower@1.0.0/readme.md`)
          return md("# Scoped Lowercase");
        return new Response("", { status: 404 });
      },
    );
    assert.equal(
      await publishedReadme("@acme/lower", "1.0.0", "README.md"),
      "# Scoped Lowercase",
    );
    assert.ok(
      calls1.every((u) => !u.startsWith(unpkg)),
      "should not touch unpkg when jsDelivr flat index resolves the file",
    );

    // 2. Placeholder text or HTML error page on jsDelivr triggers fallback to alternate file.
    mockFetch.mock.mockImplementation(async (url: URL | string) => {
      const href = typeof url === "string" ? url : url.href;
      if (href === `${cdn}/placeholder-pkg@1.0.0/README.md`)
        return md("ERROR: No README data found!");
      if (href === `${index}/placeholder-pkg@1.0.0?structure=flat`)
        return jsonRes({ files: [{ name: "/README.markdown" }] });
      if (href === `${cdn}/placeholder-pkg@1.0.0/README.markdown`)
        return md("# Real Markdown");
      return new Response("", { status: 404 });
    });
    assert.equal(
      await publishedReadme("placeholder-pkg", "1.0.0"),
      "# Real Markdown",
    );

    // 3. Total jsDelivr outage (503) falls back directly to unpkg for standard README.md.
    mockFetch.mock.mockImplementation(async (url: URL | string) => {
      const href = typeof url === "string" ? url : url.href;
      if (href.startsWith(cdn)) return new Response("Unavailable", { status: 503 });
      if (href === `${unpkg}/outage-std@2.0.0/README.md`)
        return md("# Served by Unpkg");
      return new Response("", { status: 404 });
    });
    assert.equal(
      await publishedReadme("outage-std", "2.0.0"),
      "# Served by Unpkg",
    );

    // 4. Total jsDelivr outage (503) + mixed-case Readme.md discovers via unpkg /?meta.
    mockFetch.mock.mockImplementation(async (url: URL | string) => {
      const href = typeof url === "string" ? url : url.href;
      if (href.startsWith(cdn) || href.startsWith(index))
        return new Response("Unavailable", { status: 503 });
      if (href === `${unpkg}/@acme/mixed@3.0.0/README.md`)
        return new Response("", { status: 404 });
      if (href === `${unpkg}/@acme/mixed@3.0.0/?meta`)
        return jsonRes({
          files: [{ path: "/index.js" }, { path: "/Readme.md" }],
        });
      if (href === `${unpkg}/@acme/mixed@3.0.0/Readme.md`)
        return md("# Unpkg Mixed Case");
      return new Response("", { status: 404 });
    });
    assert.equal(
      await publishedReadme("@acme/mixed", "3.0.0"),
      "# Unpkg Mixed Case",
    );

    // 5. jsDelivr 404 + jsDelivr flat index 503 falls back to unpkg /?meta for extensionless README.
    mockFetch.mock.mockImplementation(async (url: URL | string) => {
      const href = typeof url === "string" ? url : url.href;
      if (href === `${cdn}/no-ext@1.0.0/README.md`)
        return new Response("", { status: 404 });
      if (href === `${index}/no-ext@1.0.0?structure=flat`)
        return new Response("Unavailable", { status: 503 });
      if (href === `${unpkg}/no-ext@1.0.0/README.md`)
        return new Response("", { status: 404 });
      if (href === `${unpkg}/no-ext@1.0.0/?meta`)
        return jsonRes({ files: [{ path: "/README" }] });
      if (href === `${unpkg}/no-ext@1.0.0/README`)
        return new Response("Plain extensionless README", {
          status: 200,
          headers: { "Content-Type": "text/plain" },
        });
      return new Response("", { status: 404 });
    });
    assert.equal(
      await publishedReadme("no-ext", "1.0.0"),
      "Plain extensionless README",
    );

    // 6. Confirmed absence on jsDelivr flat index returns undefined without querying unpkg.
    const calls6: string[] = [];
    mockFetch.mock.mockImplementation(async (url: URL | string) => {
      const href = typeof url === "string" ? url : url.href;
      calls6.push(href);
      if (href === `${index}/truly-none@1.0.0?structure=flat`)
        return jsonRes({ files: [{ name: "/index.js" }] });
      return new Response("", { status: 404 });
    });
    assert.equal(await publishedReadme("truly-none", "1.0.0"), undefined);
    assert.ok(calls6.every((u) => !u.startsWith(unpkg)));

    // 7. Dual CDN outage (503 on both jsDelivr and unpkg) is not cached as missing and recovers next call.
    let dualOutage = true;
    mockFetch.mock.mockImplementation(async (url: URL | string) => {
      const href = typeof url === "string" ? url : url.href;
      if (dualOutage) return new Response("Unavailable", { status: 503 });
      if (href === `${cdn}/dual-outage@1.0.0/README.md`)
        return md("# Recovered");
      return new Response("", { status: 404 });
    });
    assert.equal(await publishedReadme("dual-outage", "1.0.0"), undefined);
    dualOutage = false;
    assert.equal(await publishedReadme("dual-outage", "1.0.0"), "# Recovered");
  } finally {
    if (prevCdn === undefined) delete process.env.NPMSTATS_PACKAGE_CDN;
    else process.env.NPMSTATS_PACKAGE_CDN = prevCdn;
    if (prevIndex === undefined) delete process.env.NPMSTATS_PACKAGE_INDEX;
    else process.env.NPMSTATS_PACKAGE_INDEX = prevIndex;
    if (prevUnpkg === undefined) delete process.env.NPMSTATS_FILE_INDEX;
    else process.env.NPMSTATS_FILE_INDEX = prevUnpkg;
  }
});
