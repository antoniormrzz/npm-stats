import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import {
  ARTICLE_IMAGES_MAX_BYTES,
  blogCompareUrl,
  estimateReadingMinutes,
  formatBlogDate,
  formatBlogMonthYear,
  HERO_IMAGE_MAX_BYTES,
  INLINE_IMAGE_MAX_BYTES,
  lintBlogContent,
} from "../src/domain/blog.ts";
import { loadBlogManifest } from "../scripts/lib/blog-files.mjs";
import { imageSize, svgSize } from "../scripts/lib/image-size.mjs";

const validBody = `
Picking a schema validator in late 2026 comes down to bundle budget, Standard Schema support, and how much runtime inference your forms actually need. Most popular options come first. Read each breakdown below, or [jump to the growth comparison](#growth-comparison) at the end.

## 1. Zod

Almost every tRPC router, Next.js Server Action helper, and AI tool-calling SDK accepts a Zod schema out of the box. Switching away is painful once a codebase grows past fifty endpoints. Cold parse speed still lags behind compiled alternatives, and deeply nested recursive unions can slow down \`tsc\` in large monorepos. That tradeoff works fine for backend APIs, though mobile bundles feel the weight.

\`\`\`ts
import { z } from "zod";
const User = z.object({ id: z.string().uuid(), role: z.enum(["admin", "member"]) });
\`\`\`

Docs: [zod.dev](https://zod.dev) · Stats: [zod on npmstats](/package/zod)

## 2. Valibot

Valibot flips Zod's method-chaining class design into tiny tree-shakeable functions. A login form pulls roughly a kilobyte into your client bundle instead of shipping the whole validator runtime. Error formatting takes extra boilerplate at first. Teams shipping consumer storefronts usually accept that tradeoff on day one.

Docs: [valibot.dev](https://valibot.dev) · Stats: [valibot on npmstats](/package/valibot)

## Growth comparison

![1-year npm download growth for zod and valibot](/blog-assets/validators-2026/growth.1a2b3c4d5e.webp)

Both libraries are plotted over the last 12 complete months. Zod keeps compounding on a massive base, while Valibot accelerated sharply after stabilizing v1. [Open this comparison on npmstats](/compare?a=zod&b=valibot&period=last-year&mode=growth).
`;

test("lintBlogContent accepts clean developer prose within WebP image budgets", () => {
  const errors = lintBlogContent({
    slug: "validators-2026",
    frontmatter: {
      title: "Best TypeScript Schema Validators in December 2026",
      description:
        "What each top TypeScript validator does well, where it hurts, and how their npm growth compares.",
      heroImage: "/blog-assets/validators-2026/hero.a1b2c3d4e5.webp",
      ogImage: "/blog-assets/validators-2026/og.a1b2c3d4e5.jpg",
      heroAlt: "Logos of Zod and Valibot on a dark slate background",
      packages: ["zod", "valibot"],
    },
    body: validBody,
    images: [
      { path: "/blog-assets/validators-2026/hero.a1b2c3d4e5.webp", bytes: 78 * 1024, isHero: true },
      { path: "/blog-assets/validators-2026/growth.1a2b3c4d5e.webp", bytes: 54 * 1024, isHero: false },
    ],
  });
  assert.deepEqual(errors, []);
});

test("lintBlogContent catches em-dashes, battle-tested, structural AI tells, missing links, and oversized images", () => {
  const sloppyBody = `
In today's fast-paced world, let's dive in and delve into Zod — a battle-tested game-changer. It's not just a validator, it's a lifestyle. Here's the thing: it's seamless.

![short](/blog/test/chart.png)
`;
  const errors = lintBlogContent({
    slug: "bad-post",
    frontmatter: {
      title: "Zod — A Powerhouse Validator",
      description:
        "Whether you're building a startup or enterprise app, Zod boasts great features.",
      heroImage: "/blog/test/hero.png",
      heroAlt: "short",
      packages: ["zod", "@ark/type"],
    },
    body: sloppyBody,
    images: [
      { path: "/blog-assets/bad-post/hero.1234.webp", bytes: HERO_IMAGE_MAX_BYTES + 2048, isHero: true },
      { path: "/blog-assets/bad-post/a.1234.webp", bytes: INLINE_IMAGE_MAX_BYTES + 2048, isHero: false },
      { path: "/blog-assets/bad-post/b.1234.webp", bytes: ARTICLE_IMAGES_MAX_BYTES, isHero: false },
    ],
  });

  for (const expected of [
    "em-dash",
    'banned AI cliché "delve"',
    'banned AI cliché "battle-tested"',
    'banned AI cliché "game-changer"',
    'banned AI cliché "seamless/seamlessly"',
    'banned AI cliché "whether you\'re ..."',
    "It's not just X, it's Y",
    "Here's the thing",
    "(#growth-comparison)",
    "## Growth comparison",
    "/package/zod",
    "/package/@ark/type",
    "/compare?",
    "must be optimized .webp or .svg",
    "Total image weight",
  ]) {
    assert(
      errors.some((e) => e.includes(expected)),
      `Expected an error containing "${expected}", got:\n${errors.join("\n")}`,
    );
  }
});

test("blogCompareUrl caps at 5 packages and encodes growth query cleanly", () => {
  const url = blogCompareUrl(
    ["@mui/material", "antd", "@mantine/core", "@chakra-ui/react", "@radix-ui/themes", "extra"],
    { period: "last-year", growth: true },
  );
  assert.equal(
    url,
    "/compare?a=%40mui%2Fmaterial&b=antd&c=%40mantine%2Fcore&d=%40chakra-ui%2Freact&e=%40radix-ui%2Fthemes&period=last-year&mode=growth",
  );
  assert(estimateReadingMinutes(validBody) >= 1);
});

test("imageSize reads intrinsic dimensions for WebP, JPEG, PNG, and SVG", async () => {
  const dir = mkdtempSync(join(tmpdir(), "npmstats-img-"));
  try {
    const base = sharp({
      create: { width: 1200, height: 630, channels: 3, background: { r: 16, g: 21, b: 29 } },
    });
    const webpPath = join(dir, "a.webp");
    const jpgPath = join(dir, "a.jpg");
    const pngPath = join(dir, "a.png");
    await base.clone().webp({ quality: 75 }).toFile(webpPath);
    await base.clone().jpeg({ quality: 80 }).toFile(jpgPath);
    await base.clone().png().toFile(pngPath);
    assert.deepEqual(imageSize(webpPath), { width: 1200, height: 630 });
    assert.deepEqual(imageSize(jpgPath), { width: 1200, height: 630 });
    assert.deepEqual(imageSize(pngPath), { width: 1200, height: 630 });
    assert.deepEqual(svgSize('<svg viewBox="0 0 800 400"></svg>'), { width: 800, height: 400 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("loadBlogManifest filters drafts, sorts newest first, and preserves ogImage", () => {
  const dir = mkdtempSync(join(tmpdir(), "npmstats-blog-"));
  try {
    writeFileSync(
      join(dir, "older.md"),
      `---
title: "Older Comparison Guide"
description: "An older published comparison of JavaScript HTTP clients."
pubDate: 2026-10-01
heroImage: "/blog-assets/older/hero.1111111111.webp"
heroAlt: "HTTP clients header banner"
packages: ["axios", "ky", "got", "undici", "superagent", "needle"]
---
Body words here.`,
    );
    writeFileSync(
      join(dir, "newer.md"),
      `---
title: "Newer Comparison Guide"
description: "A newer published comparison of React component libraries."
pubDate: 2026-12-12
heroImage: "/blog-assets/newer/hero.2222222222.webp"
ogImage: "/blog-assets/newer/og.3333333333.jpg"
heroAlt: "React component libraries header banner"
packages: ["@mui/material", "antd"]
comparisonPackages: ["@mui/material", "antd"]
---
Body words here.`,
    );
    writeFileSync(
      join(dir, "draft.md"),
      `---
title: "Unpublished Draft Guide"
description: "Draft post that must never appear in manifest or nav."
pubDate: 2026-12-13
heroImage: "/blog-assets/draft/hero.4444444444.webp"
heroAlt: "Draft banner alt text"
packages: ["react"]
draft: true
---
Draft body.`,
    );

    const posts = loadBlogManifest(dir);
    assert.deepEqual(
      posts.map((p) => p.slug),
      ["newer", "older"],
    );
    assert.equal(posts[0].ogImage, "/blog-assets/newer/og.3333333333.jpg");
    assert.equal(posts[1].comparisonPackages.length, 5);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("formatBlogMonthYear and formatBlogDate format UTC dates cleanly without timezone drift", () => {
  assert.equal(
    formatBlogMonthYear(new Date("2026-12-01T00:00:00.000Z")),
    "December 2026",
  );
  assert.equal(
    formatBlogDate(new Date("2026-12-01T00:00:00.000Z")),
    "December 1, 2026",
  );
  assert.equal(
    formatBlogDate(new Date("2026-09-17T00:00:00.000Z")),
    "September 17, 2026",
  );
});
