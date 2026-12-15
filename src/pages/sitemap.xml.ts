import type { APIRoute } from "astro";
import { blogPosts } from "virtual:blog-manifest";
import { popularPackages } from "../data/npmrank";
import { popularUsers } from "../data/npmusers";
import { detailUrl, validName } from "../domain/packages";

const popularComparisons = [
  ["react", "vue"],
  ["jest", "vitest", "mocha"],
  ["express", "fastify", "koa"],
  ["zod", "yup", "valibot"],
  ["vite", "webpack", "esbuild"],
  ["axios", "ky", "got"],
  ["dayjs", "date-fns", "luxon"],
  ["eslint", "biome"],
  ["prisma", "drizzle-orm"],
  ["tailwindcss", "postcss"],
];

export const prerender = true;
export const GET: APIRoute = ({ site }) => {
  const entries = new Map<string, string | undefined>();
  for (const staticPath of ["/", "/compare", "/about", "/privacy"]) {
    entries.set(staticPath, undefined);
  }
  if (blogPosts.length > 0) {
    const newest = blogPosts[0]?.updatedDate ?? blogPosts[0]?.pubDate;
    entries.set("/blog", newest?.slice(0, 10));
    for (const post of blogPosts) {
      entries.set(
        "/blog/" + post.slug,
        (post.updatedDate ?? post.pubDate).slice(0, 10),
      );
    }
  }
  for (const group of popularComparisons) {
    const params = new URLSearchParams();
    group.forEach((name, i) => params.set(["a", "b", "c", "d", "e"][i], name));
    entries.set("/compare?" + params.toString(), undefined);
  }
  for (const name of popularPackages)
    if (validName(name, "package"))
      entries.set(detailUrl("package", name, "last-month"), undefined);
  for (const name of [...popularUsers, "antoniormrzz"])
    if (validName(name, "user"))
      entries.set(detailUrl("user", name, "last-month"), undefined);

  const urls = [...entries.entries()].map(([path, lastmod]) => {
    const loc = new URL(path, site).href.replaceAll("&", "&amp;");
    return (
      "<url><loc>" +
      loc +
      "</loc>" +
      (lastmod ? "<lastmod>" + lastmod + "</lastmod>" : "") +
      "</url>"
    );
  });
  return new Response(
    '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      urls.join("") +
      "</urlset>",
    { headers: { "Content-Type": "application/xml" } },
  );
};
