#!/usr/bin/env node
/**
 * Lint blog posts: punctuation, AI tells, rhythm, structure, links, image formats,
 * image byte budgets, and that every referenced asset exists on disk.
 *
 * Usage: node scripts/lint-blog.mjs [slug]
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { parseMarkdownFile } from "./lib/blog-files.mjs";
import { lintBlogContent, OG_IMAGE_MAX_BYTES } from "../src/domain/blog.ts";

const root = resolve(import.meta.dirname, "..");
const blogDir = join(root, "src/content/blog");
const publicDir = join(root, "public");
const filterSlug = process.argv[2]?.replace(/\.md$/, "");

const files = existsSync(blogDir)
  ? readdirSync(blogDir)
      .filter((f) => f.endsWith(".md"))
      .filter((f) => !filterSlug || basename(f, ".md") === filterSlug)
  : [];

if (filterSlug && files.length === 0) {
  console.error(`src/content/blog/${filterSlug}.md not found.`);
  process.exit(1);
}
if (files.length === 0) {
  console.log("0 blog posts to lint.");
  process.exit(0);
}

let failed = false;
for (const file of files) {
  const slug = basename(file, ".md");
  const { frontmatter, body } = parseMarkdownFile(readFileSync(join(blogDir, file), "utf8"));
  if (frontmatter.draft && !filterSlug) continue;

  const errors = [];
  const images = [];
  const onDisk = (ref) => {
    const disk = join(publicDir, ref);
    if (!existsSync(disk)) {
      errors.push(`Referenced file is missing: public${ref}`);
      return undefined;
    }
    if (!ref.startsWith(`/blog-assets/${slug}/`)) {
      errors.push(`Asset ${ref} must live in /blog-assets/${slug}/.`);
    }
    return statSync(disk).size;
  };

  if (typeof frontmatter.heroImage === "string") {
    const bytes = onDisk(frontmatter.heroImage);
    if (bytes !== undefined) images.push({ path: frontmatter.heroImage, bytes, isHero: true });
  }
  if (typeof frontmatter.ogImage === "string") {
    const bytes = onDisk(frontmatter.ogImage);
    if (bytes !== undefined && bytes > OG_IMAGE_MAX_BYTES) {
      errors.push(`Social image is ${Math.round(bytes / 1024)} KB (limit ${OG_IMAGE_MAX_BYTES / 1024} KB).`);
    }
  }
  for (const [, ref] of body.matchAll(/!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    if (!ref.startsWith("/")) continue;
    const bytes = onDisk(ref);
    if (bytes !== undefined) images.push({ path: ref, bytes, isHero: false });
  }

  errors.push(...lintBlogContent({ slug, frontmatter, body, images }));
  if (errors.length) {
    failed = true;
    console.error(`\n\u2716 ${file} (${errors.length} issue${errors.length === 1 ? "" : "s"}):`);
    for (const e of errors) console.error(`  - ${e}`);
  } else {
    const kb = (images.reduce((s, i) => s + i.bytes, 0) / 1024).toFixed(1);
    console.log(`\u2714 ${file} passed (${images.length} page image${images.length === 1 ? "" : "s"}, ${kb} KB total)`);
  }
}
if (failed) process.exit(1);
