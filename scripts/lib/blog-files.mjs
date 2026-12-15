import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, basename } from "node:path";
import { parse as parseYaml } from "yaml";

export function parseMarkdownFile(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { frontmatter: {}, body: raw };
  }
  return {
    frontmatter: parseYaml(match[1]) ?? {},
    body: match[2],
  };
}

function estimateReadingMinutes(markdown) {
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, " ");
  const words = withoutCode
    .replace(/[#>*_`[\]()!-]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  const codeBlocks = (markdown.match(/```/g)?.length ?? 0) / 2;
  return Math.max(1, Math.round(words / 220 + codeBlocks * 0.4));
}

function toIsoDate(value) {
  if (!value) return undefined;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

export function loadBlogManifest(blogDir) {
  if (!existsSync(blogDir)) return [];
  const files = readdirSync(blogDir).filter((f) => f.endsWith(".md"));
  const posts = [];
  for (const file of files) {
    const slug = basename(file, ".md");
    const raw = readFileSync(join(blogDir, file), "utf8");
    const { frontmatter, body } = parseMarkdownFile(raw);
    if (frontmatter.draft) continue;
    const pubDate = toIsoDate(frontmatter.pubDate);
    if (!frontmatter.title || !pubDate) continue;
    const packages = Array.isArray(frontmatter.packages)
      ? frontmatter.packages.map(String)
      : [];
    const comparisonPackages = Array.isArray(frontmatter.comparisonPackages)
      ? frontmatter.comparisonPackages.map(String)
      : packages.slice(0, 5);
    posts.push({
      slug,
      title: String(frontmatter.title),
      description: String(frontmatter.description ?? ""),
      pubDate,
      updatedDate: toIsoDate(frontmatter.updatedDate),
      heroImage: String(frontmatter.heroImage ?? ""),
      heroAlt: String(frontmatter.heroAlt ?? frontmatter.title),
      ogImage: frontmatter.ogImage ? String(frontmatter.ogImage) : undefined,
      packages,
      comparisonPackages,
      tags: Array.isArray(frontmatter.tags) ? frontmatter.tags.map(String) : [],
      readingMinutes: estimateReadingMinutes(body),
    });
  }
  posts.sort((a, b) => b.pubDate.localeCompare(a.pubDate));
  return posts;
}
