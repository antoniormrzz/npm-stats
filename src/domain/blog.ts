export interface BlogPostSummary {
  slug: string;
  title: string;
  description: string;
  pubDate: string;
  updatedDate?: string;
  heroImage: string;
  heroAlt: string;
  ogImage?: string;
  packages: string[];
  comparisonPackages: string[];
  tags: string[];
  readingMinutes: number;
}

/** Images live under a dedicated prefix so _headers can mark them immutable. */
export const BLOG_ASSET_PREFIX = "/blog-assets/";
export const HERO_IMAGE_PATTERN = /^\/blog-assets\/[a-z0-9-]+\/[a-z0-9.-]+\.webp$/;
export const OG_IMAGE_PATTERN = /^\/blog-assets\/[a-z0-9-]+\/[a-z0-9.-]+\.jpe?g$/;

export const HERO_IMAGE_MAX_BYTES = 120 * 1024;
export const INLINE_IMAGE_MAX_BYTES = 100 * 1024;
export const ARTICLE_IMAGES_MAX_BYTES = 300 * 1024;
/** Social-only JPEG fallback. Never loaded by the article itself. */
export const OG_IMAGE_MAX_BYTES = 200 * 1024;

const BLOG_MONTH_YEAR_FMT = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const BLOG_DATE_FMT = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function formatBlogMonthYear(date: Date): string {
  return BLOG_MONTH_YEAR_FMT.format(date);
}

export function formatBlogDate(date: Date): string {
  return BLOG_DATE_FMT.format(date);
}

export function estimateReadingMinutes(markdown: string): number {
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, " ");
  const words = withoutCode
    .replace(/[#>*_`[\]()!-]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  const codeBlocks = (markdown.match(/```/g)?.length ?? 0) / 2;
  return Math.max(1, Math.round(words / 220 + codeBlocks * 0.4));
}

export function blogCompareUrl(
  packages: string[],
  options: { period?: string; growth?: boolean } = {},
): string {
  const { period = "last-year", growth = true } = options;
  const params = new URLSearchParams();
  const keys = ["a", "b", "c", "d", "e"];
  packages.slice(0, 5).forEach((pkg, idx) => {
    params.set(keys[idx], pkg);
  });
  if (period !== "last-month") params.set("period", period);
  if (growth) params.set("mode", "growth");
  return "/compare?" + params.toString();
}

const BANNED_AI_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bdelve(?:s|d|ing)?\b/i, label: "delve" },
  { pattern: /\btapestry\b/i, label: "tapestry" },
  { pattern: /\btestament to\b/i, label: "testament to" },
  { pattern: /\bgame[- ]changer\b/i, label: "game-changer" },
  { pattern: /\bin today['’]s (?:fast[- ]paced|digital|modern)\b/i, label: "in today's ..." },
  { pattern: /\bever[- ]evolving\b/i, label: "ever-evolving" },
  { pattern: /\bit['’]s worth noting\b/i, label: "it's worth noting" },
  { pattern: /\bit is worth noting\b/i, label: "it is worth noting" },
  { pattern: /\bat the end of the day\b/i, label: "at the end of the day" },
  { pattern: /\blet['’]s dive (?:right )?in\b/i, label: "let's dive in" },
  { pattern: /\bdive (?:deep|deeper) into\b/i, label: "dive deep into" },
  { pattern: /\bwithout further ado\b/i, label: "without further ado" },
  { pattern: /\bstands out as\b/i, label: "stands out as" },
  { pattern: /\bboasts\b/i, label: "boasts" },
  { pattern: /\bpowerhouse\b/i, label: "powerhouse" },
  { pattern: /\bseamless(?:ly)?\b/i, label: "seamless/seamlessly" },
  { pattern: /\bunlock(?:s|ing)? the (?:full )?potential\b/i, label: "unlock the potential" },
  { pattern: /\bwhether you['’]re (?:building|a|an|working)\b/i, label: "whether you're ..." },
  { pattern: /\bin the realm of\b/i, label: "in the realm of" },
  { pattern: /\b(?:landscape|ecosystem) is (?:constantly|rapidly)\b/i, label: "landscape is constantly/rapidly" },
  { pattern: /\bnavigat(?:e|ing) the (?:landscape|complexities|world)\b/i, label: "navigating the landscape" },
  { pattern: /\bin conclusion\b/i, label: "in conclusion" },
  { pattern: /\bsupercharge(?:s|d)?\b/i, label: "supercharge" },
  { pattern: /\bbattle[- ]tested\b/i, label: "battle-tested" },
  { pattern: /\bcutting[- ]edge\b/i, label: "cutting-edge" },
  { pattern: /\belevate(?:s|d)? your\b/i, label: "elevate your" },
  { pattern: /\bleverag(?:e|es|ed|ing)\b/i, label: "leverage" },
  { pattern: /\bharness(?:es|ed|ing)? the\b/i, label: "harness the" },
  { pattern: /\bempower(?:s|ed|ing)?\b/i, label: "empower" },
  { pattern: /\bstreamline(?:s|d)?\b/i, label: "streamline" },
  { pattern: /\b(?:plethora|myriad) of\b/i, label: "plethora/myriad of" },
  { pattern: /\bembark(?:s|ed|ing)? on\b/i, label: "embark on" },
  { pattern: /\bpivotal\b/i, label: "pivotal" },
  { pattern: /\bmeticulous(?:ly)?\b/i, label: "meticulous" },
  { pattern: /\brobust\b/i, label: "robust" },
  { pattern: /\bcomprehensive\b/i, label: "comprehensive" },
  { pattern: /\bhappy coding\b/i, label: "happy coding" },
  { pattern: /^\s*(?:moreover|furthermore)\b/im, label: "Moreover/Furthermore opener" },
];

/** Rhetorical patterns that AI detectors score heavily on. */
const STRUCTURAL_TELLS: Array<{ pattern: RegExp; label: string }> = [
  {
    pattern: /\b(?:it|this|that)['’]?s? (?:is )?not (?:just|only|merely|simply) [^.!?\n]{1,80}?[,;:]\s*(?:it|this|that)['’]?s? /i,
    label: '"It\'s not just X, it\'s Y" pivot',
  },
  {
    pattern: /\bnot (?:just|only|merely) (?:a |an |about )?[^.!?\n]{1,60}?,? but (?:also |rather )?/i,
    label: '"not just X but Y" pivot',
  },
  { pattern: /\bthe best part\?/i, label: '"The best part?" teaser' },
  { pattern: /\bthe result\?/i, label: '"The result?" teaser' },
  { pattern: /\bhere['’]s the (?:thing|kicker|catch)\b/i, label: '"Here\'s the thing" teaser' },
];

const SOFT_TRANSITIONS = /(?:^|[.!?]\s+)(Additionally|Overall|Ultimately|Notably|Importantly|In addition|Interestingly|Essentially),/g;
const MAX_SOFT_TRANSITIONS = 2;

export interface BlogImageCheck {
  path: string;
  bytes: number;
  isHero?: boolean;
}

export function stripCodeBlocks(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`[^`\n]+`/g, "code");
}

/** Plain prose only: no code, headings, tables, images, or link URLs. */
export function proseText(markdown: string): string {
  return stripCodeBlocks(markdown)
    .split("\n")
    .filter((line) => {
      const t = line.trim();
      return !(t.startsWith("#") || t.startsWith("|") || t.startsWith("![") || t.startsWith("<"));
    })
    .join("\n")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, "");
}

export function sentenceLengths(markdown: string): number[] {
  const text = proseText(markdown)
    .replace(/\b(?:e\.g|i\.e|etc|vs|approx|incl)\./gi, (m) => m.replace(/\./g, ""))
    .replace(/\b([A-Z])\./g, "$1");
  return text
    .split(/\n\s*\n/)
    .flatMap((para) => para.replace(/\s+/g, " ").split(/(?<=[.!?])\s+(?=["'(A-Z0-9])/))
    .map((s) => s.trim().split(/\s+/).filter(Boolean).length)
    .filter((n) => n >= 4);
}

/** The first sentence of each "## " section, excluding the growth finale. */
export function sectionOpeners(markdown: string): string[] {
  const sections = stripCodeBlocks(markdown).split(/^##\s+/m).slice(1);
  const openers: string[] = [];
  for (const section of sections) {
    const [heading, ...rest] = section.split("\n");
    if (/growth comparison/i.test(heading)) continue;
    const firstPara = proseText(rest.join("\n"))
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .find((p) => p.split(/\s+/).length >= 6);
    if (firstPara) openers.push(firstPara.split(/(?<=[.!?])\s/)[0]);
  }
  return openers;
}

export function lintBlogContent(input: {
  slug: string;
  frontmatter: {
    title?: string;
    description?: string;
    heroImage?: string;
    heroAlt?: string;
    ogImage?: string;
    packages?: string[];
  };
  body: string;
  images: BlogImageCheck[];
}): string[] {
  const errors: string[] = [];
  const { frontmatter, body, images } = input;
  const prose = proseText(body);

  if (!frontmatter.title || frontmatter.title.length < 10 || frontmatter.title.length > 110) {
    errors.push("Title must be between 10 and 110 characters.");
  }
  if (
    !frontmatter.description ||
    frontmatter.description.length < 40 ||
    frontmatter.description.length > 170
  ) {
    errors.push("Meta description must be between 40 and 170 characters for SERP snippets.");
  }
  if (!frontmatter.heroImage || !HERO_IMAGE_PATTERN.test(frontmatter.heroImage)) {
    errors.push("heroImage must be a hashed .webp path under /blog-assets/<slug>/.");
  }
  if (frontmatter.ogImage && !OG_IMAGE_PATTERN.test(frontmatter.ogImage)) {
    errors.push("ogImage must be a hashed .jpg path under /blog-assets/<slug>/.");
  }
  if (!frontmatter.heroAlt || frontmatter.heroAlt.length < 15) {
    errors.push("heroAlt must be at least 15 characters.");
  }

  // 1. Punctuation: no em-dashes, no spaced en-dashes, no "--" used as a dash.
  const checked = [frontmatter.title ?? "", frontmatter.description ?? "", frontmatter.heroAlt ?? "", stripCodeBlocks(body)].join("\n");
  if (checked.includes("\u2014")) {
    errors.push("Contains an em-dash (\u2014). Rewrite with commas, colons, parentheses, or periods.");
  }
  if (/ \u2013 /.test(checked) || /\s--\s/.test(checked)) {
    errors.push("Contains a spaced en-dash ( \u2013 ) or '--' used as a dash.");
  }

  // 2. Vocabulary and structural AI tells.
  for (const { pattern, label } of BANNED_AI_PATTERNS) {
    if (pattern.test(checked)) errors.push(`Contains banned AI clich\u00e9 "${label}".`);
  }
  for (const { pattern, label } of STRUCTURAL_TELLS) {
    if (pattern.test(prose)) errors.push(`Contains structural AI tell: ${label}.`);
  }
  const transitions = [...prose.matchAll(SOFT_TRANSITIONS)].length;
  if (transitions > MAX_SOFT_TRANSITIONS) {
    errors.push(
      `Uses ${transitions} filler transitions (Additionally, Overall, Ultimately, Notably...). Keep it to ${MAX_SOFT_TRANSITIONS} or fewer.`,
    );
  }

  const openers = sectionOpeners(body);
  if (openers.length >= 3) {
    const templated = openers.filter((s) => /^[\w@./-]+(?: [\w@./-]+)? (?:is|was) (?:a|an|the)\b/i.test(s)).length;
    if (templated / openers.length > 0.4) {
      errors.push(
        `${templated} of ${openers.length} sections open with "<Name> is a/an/the ...". Open with the concrete tradeoff or fact instead.`,
      );
    }
    const prefixes = new Map<string, number>();
    for (const s of openers) {
      const key = s.toLowerCase().split(/\s+/).slice(0, 3).join(" ");
      prefixes.set(key, (prefixes.get(key) ?? 0) + 1);
    }
    for (const [key, count] of prefixes) {
      if (count >= 3) errors.push(`${count} sections open with the same words "${key}...".`);
    }
  }

  // 3. Rhythm: robotic text has uniform sentence lengths.
  const lengths = sentenceLengths(body);
  if (lengths.length >= 12) {
    const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length;
    const sd = Math.sqrt(lengths.reduce((s, n) => s + (n - mean) ** 2, 0) / lengths.length);
    if (sd < 4.5) {
      errors.push(
        `Sentence lengths look too uniform (stdDev=${sd.toFixed(1)} words). Mix short punchy sentences with longer technical ones.`,
      );
    }
    const short = lengths.filter((n) => n <= 8).length;
    if (short / lengths.length < 0.12) {
      errors.push("Almost no short sentences (8 words or fewer). Real engineers write some blunt ones.");
    }
  }

  // 4. Structure, hook, and links.
  if (!body.slice(0, 1500).includes("(#growth-comparison)")) {
    errors.push("Intro must include a jump link to (#growth-comparison) near the top.");
  }
  if (!/^##\s+growth comparison\s*$/im.test(body)) {
    errors.push('Article must contain a "## Growth comparison" heading (generates #growth-comparison).');
  }
  for (const pkg of frontmatter.packages ?? []) {
    if (!body.includes(`/package/${pkg})`) && !body.includes(`/package/${encodeURIComponent(pkg)})`)) {
      errors.push(`Missing internal npmstats link to /package/${pkg}.`);
    }
  }
  if (!/\]\(https?:\/\/(?!(?:www\.)?npmstats\.info)/i.test(body)) {
    errors.push("Article must link to official package websites or documentation.");
  }
  if (!/\]\(\/compare\?[^)]*mode=growth/.test(body)) {
    errors.push("Growth comparison section must link to the live /compare?...&mode=growth chart.");
  }

  // 5. Image formats and byte budgets.
  const inlineRefs = [...body.matchAll(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)];
  for (const [, alt, ref] of inlineRefs) {
    if (!/\.(webp|svg)$/i.test(ref)) {
      errors.push(`Inline image "${ref}" must be optimized .webp or .svg (no raw .png/.jpg).`);
    }
    if (ref.startsWith("/") && !ref.startsWith("/blog-assets/")) {
      errors.push(`Inline image "${ref}" must live under /blog-assets/<slug>/.`);
    }
    if (alt.trim().length < 15) errors.push(`Inline image "${ref}" needs descriptive alt text.`);
  }
  let total = 0;
  for (const img of images) {
    total += img.bytes;
    const max = img.isHero ? HERO_IMAGE_MAX_BYTES : INLINE_IMAGE_MAX_BYTES;
    if (img.bytes > max) {
      errors.push(`Image "${img.path}" is ${Math.round(img.bytes / 1024)} KB (limit ${Math.round(max / 1024)} KB).`);
    }
  }
  if (total > ARTICLE_IMAGES_MAX_BYTES) {
    errors.push(
      `Total image weight is ${Math.round(total / 1024)} KB (limit ${Math.round(ARTICLE_IMAGES_MAX_BYTES / 1024)} KB).`,
    );
  }
  return errors;
}
