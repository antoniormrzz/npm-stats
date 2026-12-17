import assert from "node:assert/strict";
import test from "node:test";
import { linkAttributes } from "../src/domain/links.ts";
import {
  pickReadmeFile,
  readmeLinkUrl,
  readmeResourceUrl,
  readmeSrcSet,
} from "../src/domain/readme.ts";

const repo = "https://github.com/example/tool";
const link = (href: string) => readmeLinkUrl(href, "current", repo, "docs");

test("README package links preserve the supported npm destination", () => {
  for (const [href, path] of [
    ["https://npmjs.com/package/react/", "/package/react"],
    [
      "//www.npmjs.com/package/@demo/tool?activeTab=dependencies",
      "/package/@demo/tool#dependencies",
    ],
    [
      "http://npmjs.com/package/%40demo%2Ftool?activeTab=readme",
      "/package/@demo/tool#readme",
    ],
    [
      "https://www.npmjs.com/package/react#readme",
      "/package/react#readme",
    ],
  ])
    assert.equal(link(href), path);
  assert.equal(link("#usage"), "#readme-usage");
  assert.equal(link("guide.md"), repo + "/blob/HEAD/docs/guide.md");
});

test("README links keep their original destination when there is no equivalent view", () => {
  for (const href of [
    "https://www.npmjs.com/package/current",
    "https://www.npmjs.com/package/react/v/18.3.1",
    "https://www.npmjs.com/package/react?activeTab=code",
    "https://www.npmjs.com/package/react?activeTab=readme&file=index.js",
    "https://www.npmjs.com/package/react?activeTab=readme#installation",
    "https://www.npmjs.com/package/react#installation",
    "https://www.npmjs.com/package/react?activeTab=readme#dependencies",
    "https://www.npmjs.com/package/%ZZ",
    "https://www.npmjs.com/package/@scope",
    "https://www.npmjs.com/~react",
    "https://www.npmjs.com:444/package/react",
    "https://user@www.npmjs.com/package/react",
    "https://npmjs.com.example.org/package/react",
    "https://registry.npmjs.org/react",
    "mailto:maintainer@example.org",
  ])
    assert.equal(link(href), href);
});

test("only external web destinations get new-tab attributes", () => {
  for (const href of [
    "/",
    "#readme",
    "?period=last-month",
    "https://npmstats.info/search",
    "//www.npmstats.info/package/react",
    "mailto:user@example.org",
    "data:text/csv,a,b",
    "blob:https://www.npmstats.info/id",
    undefined,
  ])
    assert.deepEqual(linkAttributes(href), { href });
  for (const href of [
    "https://github.com/demo",
    "//npmstats.info.example.org",
    "http://example.org",
    link("guide.md"),
  ]) {
    assert.deepEqual(linkAttributes(href), {
      href,
      target: "_blank",
      rel: "noopener",
      "aria-describedby": "opens-in-new-tab",
    });
  }
});

test("pickReadmeFile handles casing, extensions, priority, and ignores nested or non-README files", () => {
  assert.equal(pickReadmeFile(["/index.js", "/readme.md"]), "readme.md");
  assert.equal(pickReadmeFile(["/index.js", "/Readme.md"]), "Readme.md");
  assert.equal(pickReadmeFile(["/index.js", "/README.MD"]), "README.MD");
  assert.equal(
    pickReadmeFile(["/index.js", "/README.markdown"]),
    "README.markdown",
  );
  assert.equal(pickReadmeFile(["/index.js", "/README"]), "README");
  assert.equal(
    pickReadmeFile(["/docs/README.md", "/README.txt", "/readme.md"]),
    "readme.md",
  );
  assert.equal(
    pickReadmeFile(["/readme.md", "/README.md"]),
    "README.md",
  );
  assert.equal(
    pickReadmeFile(["/README.txt", "/README"]),
    "README.txt",
  );
  assert.equal(
    pickReadmeFile([
      "/docs/README.md",
      "/packages/a/README.md",
      "/../README.md",
      "docs\\README.md",
      "/README.png",
      "/README.svg",
      "/README.html",
      "/README.json",
      "/README.zh-CN.md",
      null,
      42,
    ]),
    undefined,
  );
});

test("readmeResourceUrl rewrites absolute GitHub /blob/ image URLs safely without breaking links or LFS queries", () => {
  assert.equal(
    readmeResourceUrl(
      "https://github.com/vercel/ai/blob/HEAD/assets/hero.gif",
      "",
      true,
    ),
    "https://raw.githubusercontent.com/vercel/ai/HEAD/assets/hero.gif",
  );
  assert.equal(
    readmeResourceUrl(
      "//www.github.com/vercel/ai/blob/refs/heads/main/assets/logo.svg#gh-dark-mode-only",
      repo,
      true,
    ),
    "https://raw.githubusercontent.com/vercel/ai/refs/heads/main/assets/logo.svg#gh-dark-mode-only",
  );
  assert.equal(
    readmeSrcSet(
      "https://github.com/vercel/ai/blob/main/a.png 1x, https://github.com/vercel/ai/blob/main/b.png 2x",
      repo,
      "",
    ),
    "https://raw.githubusercontent.com/vercel/ai/main/a.png 1x, https://raw.githubusercontent.com/vercel/ai/main/b.png 2x",
  );

  // Regular links to GitHub /blob/ pages must never be rewritten to raw files.
  assert.equal(
    readmeLinkUrl(
      "https://github.com/vercel/ai/blob/HEAD/assets/hero.gif",
      "ai",
      repo,
      "",
    ),
    "https://github.com/vercel/ai/blob/HEAD/assets/hero.gif",
  );

  // Leave ?raw=true (Git LFS redirects), user-attachments, ports, auth, and non-GitHub hosts untouched.
  for (const untouched of [
    "https://github.com/owner/repo/blob/main/lfs.gif?raw=true",
    "https://github.com/owner/repo/blob/main/lfs.gif?raw=1",
    "https://github.com/owner/repo/assets/12345/abcd-efgh",
    "https://github.com/user-attachments/assets/abcd-efgh",
    "https://github.com/owner/repo/tree/main/assets",
    "https://github.com/owner/repo/blob/main",
    "https://github.com:444/owner/repo/blob/main/a.png",
    "https://user@github.com/owner/repo/blob/main/a.png",
    "https://github.com.example.org/owner/repo/blob/main/a.png",
  ]) {
    assert.equal(readmeResourceUrl(untouched, repo, true), untouched);
  }
});
