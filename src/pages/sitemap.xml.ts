import { popularPackages } from "../data/npmrank";
import { popularUsers } from "../data/npmusers";
import { detailUrl } from "../domain/packages";
export const prerender = true;
export function GET() {
  const site = "https://www.npmstats.info";
  const modified = new Date().toISOString();
  function entry(path: string, priority: number, frequency = "monthly") {
    return (
      "<url><loc>" +
      site +
      path +
      "</loc><lastmod>" +
      modified +
      "</lastmod><changefreq>" +
      frequency +
      "</changefreq><priority>" +
      priority +
      "</priority></url>"
    );
  }
  const urls = [
    entry("", 0.9),
    ...popularPackages.map((n) =>
      entry(detailUrl("package", n, "last-month"), 0.7),
    ),
    ...popularUsers.map((n) => entry(detailUrl("user", n, "last-month"), 0.8)),
    entry(detailUrl("user", "antoniormrzz", "last-month"), 0.8, "daily"),
    entry("/about", 0.3),
    entry("/sponsor", 0.3),
  ];
  return new Response(
    '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      urls.join("") +
      "</urlset>",
    { headers: { "Content-Type": "application/xml" } },
  );
}
