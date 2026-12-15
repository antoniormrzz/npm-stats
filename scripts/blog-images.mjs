#!/usr/bin/env node
/**
 * Build budget-capped blog images. Output goes to public/blog-assets/<slug>/
 * with content-hashed names (served with immutable cache headers).
 *
 * Hero (hybrid): AI background + real logos composited on legible plates.
 *   node scripts/blog-images.mjs hero --slug <slug> --bg <background.png> \
 *     --logos "MUI=https://cdn.simpleicons.org/mui,shadcn/ui=https://cdn.simpleicons.org/shadcnui|dark"
 *   Logo entry: Label=<url or local path>[|dark]. Default plate is light, so black
 *   and colored marks stay visible. Add |dark only for white-only marks.
 *   Writes hero.<hash>.webp (1200x630, <=120 KB) and og.<hash>.jpg (social fallback, <=200 KB).
 *
 * Growth chart: the ONLY network work in the blog workflow. One page load of /compare.
 *   node scripts/blog-images.mjs chart --slug <slug> --packages "a,b,c,d,e" \
 *     [--period last-year|last-month] [--base http://127.0.0.1:4321]
 *   Writes growth.<hash>.webp (<=100 KB) and prints the final growth % per package,
 *   read from the same page, so article text matches the chart exactly.
 */

import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import sharp from "sharp";

const root = resolve(import.meta.dirname, "..");
const HERO_MAX_BYTES = 120 * 1024;
const OG_MAX_BYTES = 200 * 1024;
const CHART_MAX_BYTES = 100 * 1024;
const HERO_W = 1200;
const HERO_H = 630;

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        args[token.slice(2)] = next;
        i++;
      } else args[token.slice(2)] = "true";
    } else args._.push(token);
  }
  return args;
}

function requireSlug(args) {
  if (!args.slug || !/^[a-z0-9-]+$/.test(args.slug)) {
    throw new Error("--slug is required (lowercase letters, digits, hyphens).");
  }
  return args.slug;
}

/** Replace previous outputs of the same kind, then write the hashed file. */
function writeAsset(slug, kind, ext, buffer) {
  const dir = join(root, "public/blog-assets", slug);
  mkdirSync(dir, { recursive: true });
  for (const file of readdirSync(dir)) {
    if (file.startsWith(kind + ".") && file.endsWith("." + ext)) rmSync(join(dir, file));
  }
  const hash = createHash("sha256").update(buffer).digest("hex").slice(0, 10);
  const name = `${kind}.${hash}.${ext}`;
  writeFileSync(join(dir, name), buffer);
  return `/blog-assets/${slug}/${name}`;
}

/** Step quality down until under budget. Never resizes: dimensions are part of the contract. */
async function encodeWithinBudget(input, format, maxBytes, label) {
  for (const quality of [84, 78, 72, 66, 60, 54, 48, 42]) {
    const pipeline = sharp(input);
    const buf =
      format === "webp"
        ? await pipeline.webp({ quality, effort: 6, smartSubsample: true }).toBuffer()
        : await pipeline.jpeg({ quality, mozjpeg: true, progressive: true }).toBuffer();
    if (buf.byteLength <= maxBytes) return { buffer: buf, quality };
  }
  throw new Error(
    `${label} exceeds ${Math.round(maxBytes / 1024)} KB even at quality 42. ` +
      "Regenerate a calmer background (less noise and fine texture) and retry.",
  );
}

async function loadLogo(source) {
  if (/^https?:\/\//i.test(source)) {
    const res = await fetch(source, { headers: { "user-agent": "npmstats-blog-images/2.0" } });
    if (!res.ok) throw new Error(`Logo fetch failed (${res.status}): ${source}`);
    return Buffer.from(await res.arrayBuffer());
  }
  return readFileSync(resolve(source));
}

function escapeXml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function roundedMask(size, radius) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${radius}" fill="#fff"/></svg>`,
  );
}

async function buildHero(args) {
  const slug = requireSlug(args);
  if (!args.bg) throw new Error("--bg <background image> is required.");
  const entries = (args.logos ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6)
    .map((pair) => {
      const eq = pair.indexOf("=");
      const label = eq === -1 ? "" : pair.slice(0, eq).trim();
      let src = eq === -1 ? pair : pair.slice(eq + 1).trim();
      const dark = src.endsWith("|dark");
      if (dark) src = src.slice(0, -5);
      return { label, src, dark };
    });

  const composites = [
    {
      input: Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${HERO_W}" height="${HERO_H}">
          <defs><radialGradient id="v" cx="50%" cy="45%" r="70%">
            <stop offset="0%" stop-color="#090c11" stop-opacity="0.15"/>
            <stop offset="100%" stop-color="#090c11" stop-opacity="0.7"/>
          </radialGradient></defs>
          <rect width="${HERO_W}" height="${HERO_H}" fill="url(#v)"/>
        </svg>`,
      ),
      top: 0,
      left: 0,
    },
  ];

  const tile = entries.length <= 4 ? 156 : 136;
  const plate = Math.round(tile * 0.58);
  const icon = Math.round(plate * 0.68);
  const gap = 26;
  const rowW = entries.length * tile + Math.max(0, entries.length - 1) * gap;
  const startX = Math.round((HERO_W - rowW) / 2);
  const top = Math.round((HERO_H - tile) / 2);

  for (const [i, item] of entries.entries()) {
    const left = startX + i * (tile + gap);
    const plateTop = top + 16;
    const plateLeft = left + Math.round((tile - plate) / 2);
    const label = item.label
      ? `<text x="${tile / 2}" y="${tile - 18}" text-anchor="middle" fill="#dbe3ee" font-family="Inter, system-ui, sans-serif" font-size="15" font-weight="600">${escapeXml(item.label.slice(0, 16))}</text>`
      : "";
    composites.push({
      input: Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${tile}" height="${tile}">
          <rect x="1" y="1" width="${tile - 2}" height="${tile - 2}" rx="24" fill="#0d1118" fill-opacity="0.88" stroke="#3a495e" stroke-width="1.5"/>
          <rect x="${(tile - plate) / 2}" y="16" width="${plate}" height="${plate}" rx="${Math.round(plate * 0.24)}" fill="${item.dark ? "#1a2230" : "#eef2f7"}"/>
          ${label}
        </svg>`,
      ),
      top,
      left,
    });
    const logo = await sharp(await loadLogo(item.src), { density: 300 })
      .resize(icon, icon, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .composite([{ input: roundedMask(icon, Math.round(icon * 0.22)), blend: "dest-in" }])
      .png()
      .toBuffer();
    composites.push({
      input: logo,
      top: plateTop + Math.round((plate - icon) / 2),
      left: plateLeft + Math.round((plate - icon) / 2),
    });
  }

  const base = await sharp(resolve(args.bg))
    .resize(HERO_W, HERO_H, { fit: "cover", position: "attention" })
    .composite(composites)
    .png()
    .toBuffer();

  const hero = await encodeWithinBudget(base, "webp", HERO_MAX_BYTES, "Hero WebP");
  const og = await encodeWithinBudget(base, "jpeg", OG_MAX_BYTES, "Social JPEG");
  const heroPath = writeAsset(slug, "hero", "webp", hero.buffer);
  const ogPath = writeAsset(slug, "og", "jpg", og.buffer);
  console.log(`hero: ${heroPath} (${(hero.buffer.byteLength / 1024).toFixed(1)} KB, q${hero.quality}, ${HERO_W}x${HERO_H})`);
  console.log(`og:   ${ogPath} (${(og.buffer.byteLength / 1024).toFixed(1)} KB, q${og.quality}, social only)`);
  console.log(`\nFrontmatter:\nheroImage: "${heroPath}"\nogImage: "${ogPath}"`);
}

async function buildChart(args) {
  const slug = requireSlug(args);
  const pkgs = (args.packages ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (pkgs.length < 2 || pkgs.length > 5) throw new Error("--packages needs 2 to 5 names.");
  const period = args.period || "last-year";
  const base = (args.base || "http://127.0.0.1:4321").replace(/\/+$/, "");
  const params = new URLSearchParams();
  pkgs.forEach((p, i) => params.set("abcde"[i], p));
  if (period !== "last-month") params.set("period", period);
  params.set("mode", "growth");
  const url = `${base}/compare?${params}`;
  const caption =
    (period === "last-year" ? "Last 12 complete months" : "Last 30 days") +
    " \u00b7 npm download growth \u00b7 npmstats.info";

  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || "chrome" });
  try {
    const page = await (
      await browser.newContext({ viewport: { width: 1120, height: 900 }, deviceScaleFactor: 2, colorScheme: "dark" })
    ).newPage();
    const response = await page.goto(url, { waitUntil: "networkidle", timeout: 45_000 });
    if (!response || response.status() >= 400) {
      throw new Error(`Compare page returned HTTP ${response?.status()} for ${url}`);
    }
    const panel = page.locator("section.panel.comparison").first();
    await panel.waitFor({ state: "visible", timeout: 25_000 });
    const text = await panel.innerText();
    if (/starting at zero downloads/i.test(text)) {
      throw new Error(
        "A package had zero downloads at the start of the window, so growth is undefined. " +
          "Swap that newcomer for one with 12+ months of history, or rerun every package with --period last-month and say so in the caption.",
      );
    }
    if ((await page.locator("svg.history-lines").count()) === 0) {
      throw new Error(`No chart lines rendered: ${text.slice(0, 200)}`);
    }

    const values = await page.evaluate(() => {
      const table = document.querySelector(".comparison-table table");
      if (!table) return null;
      const names = [...table.querySelectorAll("thead th")].slice(1).map((th) => th.textContent.trim());
      const rows = [...table.querySelectorAll("tbody tr")];
      const last = rows.at(-1);
      return {
        from: rows[0]?.querySelector("th")?.textContent.trim(),
        to: last?.querySelector("th")?.textContent.trim(),
        growth: Object.fromEntries(
          names.map((n, i) => [n, last?.querySelectorAll("td")[i]?.textContent.trim() ?? "Unavailable"]),
        ),
      };
    });

    await page.evaluate((label) => {
      const section = document.querySelector("section.panel.comparison");
      const note = document.createElement("p");
      note.textContent = label;
      note.style.cssText = "margin:0 0 .6rem;font-size:.85rem;font-weight:600;letter-spacing:.01em;color:#96a2b2";
      section.prepend(note);
      for (const el of section.querySelectorAll(".compare-heading .icon-action, #show-values, badge-tip"))
        el.style.display = "none";
    }, caption);
    await page.waitForTimeout(150);

    const png = await panel.screenshot({ type: "png" });
    const meta = await sharp(png).metadata();
    const width = Math.min(meta.width ?? 1600, 1600);
    const resized = await sharp(png).resize({ width, withoutEnlargement: true }).png().toBuffer();
    const chart = await encodeWithinBudget(resized, "webp", CHART_MAX_BYTES, "Growth chart WebP");
    const chartPath = writeAsset(slug, "growth", "webp", chart.buffer);

    console.log(`chart: ${chartPath} (${(chart.buffer.byteLength / 1024).toFixed(1)} KB, q${chart.quality})`);
    console.log(`source: ${url.replace(base, "")}`);
    console.log("\nFinal growth values shown in the chart (quote these exactly, never recompute):");
    console.log(JSON.stringify(values, null, 2));
    console.log(`\nMarkdown:\n![Descriptive alt text naming all ${pkgs.length} packages and the time window](${chartPath})`);
  } finally {
    await browser.close();
  }
}

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0];
if (cmd === "hero") await buildHero(args);
else if (cmd === "chart") await buildChart(args);
else {
  console.error("Usage: node scripts/blog-images.mjs <hero|chart> --slug <slug> [options]");
  process.exit(1);
}
