#!/usr/bin/env node
/**
 * Verify every external link in a blog post resolves. Contacts only the linked
 * sites (official docs/homepages). Never npm or npmstats.
 *
 * Usage: node scripts/check-blog-links.mjs <slug>
 * Exit 1 on dead links (404/410/5xx/DNS failure). 401/403/429 are reported as
 * warnings because many docs sites block scripted requests; open those manually.
 */

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseMarkdownFile } from "./lib/blog-files.mjs";

const slug = process.argv[2]?.replace(/\.md$/, "");
if (!slug) {
  console.error("Usage: node scripts/check-blog-links.mjs <slug>");
  process.exit(1);
}
const root = resolve(import.meta.dirname, "..");
const { body } = parseMarkdownFile(readFileSync(join(root, "src/content/blog", slug + ".md"), "utf8"));
const links = [
  ...new Set(
    [...body.replace(/```[\s\S]*?```/g, "").matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)]
      .map((m) => m[1])
      .filter((u) => !/^https?:\/\/(?:www\.)?(?:npmstats\.info|npmjs\.com|registry\.npmjs\.org)\b/i.test(u)),
  ),
];

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

async function check(url) {
  for (const method of ["HEAD", "GET"]) {
    try {
      const res = await fetch(url, {
        method,
        redirect: "follow",
        signal: AbortSignal.timeout(12_000),
        headers: { "user-agent": UA, accept: "text/html,*/*" },
      });
      if (method === "HEAD" && (res.status === 405 || res.status === 403 || res.status >= 500)) continue;
      return { url, status: res.status, final: res.url };
    } catch (error) {
      if (method === "GET") return { url, status: 0, error: error.cause?.code ?? error.message };
    }
  }
}

const results = [];
for (let i = 0; i < links.length; i += 5) {
  results.push(...(await Promise.all(links.slice(i, i + 5).map(check))));
}

let dead = 0;
for (const r of results) {
  const moved = r.final && r.final.replace(/\/$/, "") !== r.url.replace(/\/$/, "") ? ` -> ${r.final}` : "";
  if (r.status >= 200 && r.status < 400) console.log(`ok   ${r.status} ${r.url}${moved}`);
  else if ([401, 403, 429].includes(r.status)) console.log(`warn ${r.status} ${r.url} (bot-protected, verify manually)`);
  else {
    dead++;
    console.error(`DEAD ${r.status || r.error} ${r.url}`);
  }
}
console.log(`\n${results.length} external links checked, ${dead} dead.`);
if (dead) process.exit(1);
