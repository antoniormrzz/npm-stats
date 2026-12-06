import type { APIRoute } from "astro";
import { popularPackages } from "../data/npmrank";
import { popularUsers } from "../data/npmusers";
import { detailUrl, validName } from "../domain/packages";

export const prerender = true;
export const GET: APIRoute = ({ site }) => {
  const paths = new Set(["/", "/search", "/compare", "/about", "/sponsor"]);
  for (const name of popularPackages)
    if (validName(name, "package"))
      paths.add(detailUrl("package", name, "last-month"));
  for (const name of [...popularUsers, "antoniormrzz"])
    if (validName(name, "user"))
      paths.add(detailUrl("user", name, "last-month"));

  const urls = [...paths].map(
    (path) =>
      "<url><loc>" +
      new URL(path, site).href.replaceAll("&", "&amp;") +
      "</loc></url>",
  );
  return new Response(
    '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      urls.join("") +
      "</urlset>",
    { headers: { "Content-Type": "application/xml" } },
  );
};
