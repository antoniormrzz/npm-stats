import { fundingLinks, installHooks } from "./install-details.ts";
import type { TypeManifest } from "./type-evidence.ts";
import {
  dependencyBranches,
  type ManifestDependencies,
} from "./dependencies.ts";
export const periods = {
  "last-day": "Daily",
  "last-week": "Weekly",
  "last-month": "Monthly",
  "last-year": "Yearly",
} as const;
export type Period = keyof typeof periods;
export type Kind = "user" | "package";
export type Download = { day: string; downloads: number };
export const periodOf = (value: string | null): Period =>
  value && Object.hasOwn(periods, value) ? (value as Period) : "last-month";

export function validName(name: string, kind: Kind) {
  if (typeof name !== "string" || name.length > 214) return false;
  const segment = /^[\w~-][\w.~-]*$/;
  const parts = name.split("/");
  if (kind === "package" && parts.length === 2 && parts[0].startsWith("@"))
    return segment.test(parts[0].slice(1)) && segment.test(parts[1]);
  return parts.length === 1 && segment.test(name);
}
export function nameFromPath(path: string, kind: Kind) {
  try {
    const name = decodeURIComponent(
      path.slice(kind.length + 2).replace(/\/$/, ""),
    );
    return validName(name, kind) ? name : "";
  } catch {
    return "";
  }
}
export function packagePath(name: string) {
  return name.startsWith("@")
    ? "@" + name.slice(1).split("/").map(encodeURIComponent).join("/")
    : encodeURIComponent(name);
}
export function detailUrl(
  kind: Kind,
  name: string,
  period: Period = "last-month",
  page = 1,
  extra?: Record<string, string | undefined>,
) {
  const query = new URLSearchParams();
  if (period !== "last-month") query.set("period", period);
  if (page > 1) query.set("page", String(page));
  if (extra)
    for (const [key, value] of Object.entries(extra))
      if (value) query.set(key, value);
  const path =
    "/" +
    kind +
    "/" +
    (kind === "package" ? packagePath(name) : encodeURIComponent(name));
  const search = query.toString();
  return search ? path + "?" + search : path;
}
export function pageOf(value: string | null) {
  if (value === null) return 1;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}
export function pageItems<T>(items: T[], page: number) {
  return items.slice((page - 1) * 10, page * 10);
}
const monthFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
export function countLabel(day: string, period: Period) {
  return period === "last-year" ? monthFormat.format(new Date(day)) : day;
}
export function hasReadme(text: unknown): text is string {
  return (
    typeof text === "string" &&
    !!text.trim() &&
    !/^ERROR: No README data found!?$/i.test(text.trim())
  );
}
export type Manifest = ManifestDependencies &
  TypeManifest & {
    description?: string;
    funding?: unknown;
    scripts?: Record<string, unknown>;
    gypfile?: boolean;
    license?: unknown;
    bin?: string | Record<string, string>;
    author?: { name?: string; email?: string } | string;
    maintainers?: { name?: string }[];
    readme?: string;
    homepage?: string;
    repository?: { url?: string; directory?: string } | string;
    bugs?: { url?: string };
    _npmUser?: {
      name?: string;
      email?: string;
      trustedPublisher?: { id?: string };
    };
  };
export type Metadata = Manifest & {
  time?: Record<string, string>;
  readmeFilename?: string;
  "dist-tags": Record<string, string>;
  versions: Record<string, Manifest>;
};
const validDate = (value?: string) =>
  value && Number.isFinite(Date.parse(value)) ? value : undefined;
export const avatarUrl = (name: string) =>
  "https://api.dicebear.com/8.x/thumbs/png?seed=" + encodeURIComponent(name);
export function primaryVersion(
  tags?: Record<string, string>,
  versions?: Record<string, unknown>,
) {
  const has = (v: unknown): v is string =>
    typeof v === "string" && !!v && (!versions || Object.hasOwn(versions, v));
  if (tags) {
    if (has(tags.latest)) return tags.latest;
    if (has(tags.beta)) return tags.beta;
    for (const v of Object.values(tags)) if (has(v)) return v;
  }
  if (versions) return Object.keys(versions).at(-1);
  return undefined;
}
export function repoUrl(repo: string, directory = "") {
  if (!repo) return "";
  const segments = directory
    .replace(/\\/g, "/")
    .split("/")
    .filter((s) => s && s !== ".");
  if (!segments.length || segments.includes("..")) return repo;
  return repo + "/tree/HEAD/" + segments.map(encodeURIComponent).join("/");
}
const htmlEntities: Record<string, string> = {
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
  "&amp;": "&",
  "&mdash;": "—",
  "&ndash;": "–",
  "&hellip;": "…",
  "&copy;": "©",
  "&reg;": "®",
  "&trade;": "™",
  "&rarr;": "→",
  "&larr;": "←",
  "&bull;": "•",
  "&middot;": "·",
  "&lsquo;": "‘",
  "&rsquo;": "’",
  "&ldquo;": "“",
  "&rdquo;": "”",
};
const maxDescriptionLength = 300;
const imageUrlPattern =
  /^(?:https?:\/\/|\/\/|\.{0,2}\/)|\.[a-z0-9]{2,5}(?:[?#]|$)/i;
const looksLikeHtml = (text: string) => {
  const unquoted = text.replace(/`[^`]+`/g, "");
  return (
    /<!--/.test(unquoted) ||
    /<\/[a-z][a-z0-9-]*\s*>/i.test(unquoted) ||
    /<[a-z][a-z0-9-]*\s+[a-z][a-z0-9:-]*\s*=/i.test(unquoted) ||
    /^<(?:p|div|center|picture|source|table|section|header|figure|blockquote|h[1-6]|hr|br|img)(?:[\s/>]|$)/i.test(
      unquoted,
    )
  );
};
function decodeHtmlEntities(text: string) {
  return text.replace(
    /&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi,
    (entity, hex?: string, dec?: string) => {
      if (hex || dec) {
        const code = hex ? parseInt(hex, 16) : parseInt(dec!, 10);
        if (
          Number.isFinite(code) &&
          code >= 32 &&
          code <= 0x10ffff &&
          !(code >= 0xd800 && code <= 0xdfff)
        )
          return String.fromCodePoint(code);
        return entity;
      }
      return htmlEntities[entity.toLowerCase()] ?? entity;
    },
  );
}
export function cleanDescription(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  let text = raw.replace(/\s+/g, " ").trim();
  if (!text) return undefined;
  let stripped = false;
  if (looksLikeHtml(text)) {
    stripped = true;
    text = decodeHtmlEntities(
      text
        .replace(
          /<(style|script)\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
          " ",
        )
        .replace(/<!--[\s\S]*?(?:-->|$)/g, " ")
        .replace(
          /<\/?[a-z][a-z0-9-]*(?:\s+(?:[^>"']|"[^"]*"|'[^']*')*|\s*\/)?>/gi,
          " ",
        )
        .replace(/<\/?[a-z][a-z0-9-]*(?:[\s/][\s\S]*)?$/i, "")
        .replace(/<\/?$/, ""),
    );
  }
  let strippedMarkdown = false;
  text = text
    .replace(/^#{1,6}\s+/, () => {
      stripped = true;
      return "";
    })
    .replace(/(?:^|\s)\[[^\]]+\]:\s*https?:\/\/\S+/gi, () => {
      stripped = true;
      strippedMarkdown = true;
      return " ";
    })
    .replace(/\[!\[[^\]]*\]\(([^)]*)\)\]\([^)]*\)/g, (match, url: string) => {
      if (!imageUrlPattern.test(url.trim())) return match;
      stripped = true;
      strippedMarkdown = true;
      return " ";
    })
    .replace(/!\[[^\]]*\]\(([^)]*)\)/g, (match, url: string) => {
      if (!imageUrlPattern.test(url.trim())) return match;
      stripped = true;
      strippedMarkdown = true;
      return " ";
    })
    .replace(
      /\[!\[[^\]]*\]\[[^\]]*\]\]\[[^\]]*\]|!\[[^\]]*\]\[[^\]]*\]/g,
      () => {
        stripped = true;
        strippedMarkdown = true;
        return " ";
      },
    )
    .replace(/\[!\[[^\]]*\]\(([^)]*)\)\]\([^)]*$/, (match, url: string) => {
      if (!imageUrlPattern.test(url.trim())) return match;
      stripped = true;
      strippedMarkdown = true;
      return "";
    })
    .replace(/\[?!\[[^\]]*\]\(([^)]*)$/, (match, url: string) => {
      const trimmed = url.trim();
      if (
        !strippedMarkdown &&
        !/^(?:https?:\/\/|\/\/|\.{0,2}\/)/i.test(trimmed)
      )
        return match;
      stripped = true;
      strippedMarkdown = true;
      return "";
    });
  if (strippedMarkdown) {
    text = text.replace(
      /\[?!\[[^\]]*(?:\](?:\[[^\]]*(?:\]\[[^\]]*)?|\([^)]*)?)?$/,
      "",
    );
  }
  let strippedLinks = false;
  text = text
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gi, (_, label: string) => {
      stripped = true;
      strippedLinks = true;
      return label;
    })
    .replace(/\[([^\]]+)\]\(([^)]*)$/, (match, label: string, url: string) => {
      const trimmed = url.trim();
      if (
        /^https?:\/\//i.test(trimmed) ||
        (strippedLinks &&
          (trimmed === "" ||
            /^h(?:t(?:t(?:p(?:s?(?::(?:\/(?:\/)?)?)?)?)?)?)?$/i.test(trimmed)))
      ) {
        stripped = true;
        return label;
      }
      return match;
    });
  text = text.replace(/\s+/g, " ").trim();
  if (!text) return undefined;
  if (stripped && !/[\p{L}\p{N}]/u.test(text)) return undefined;
  if (text.length > maxDescriptionLength) {
    const slice = text.slice(0, maxDescriptionLength);
    const cut = slice.lastIndexOf(" ");
    text = (cut > 200 ? slice.slice(0, cut) : slice).trimEnd() + "…";
  }
  return text;
}
export function packageInfo(metadata: Metadata) {
  const tags = metadata["dist-tags"];
  const version = primaryVersion(tags, metadata.versions);
  const manifest = version ? metadata.versions[version] : undefined;
  if (!version || !manifest) throw new Error("Missing published version");
  const home = [metadata.homepage, manifest.homepage].find(
    (url) => url && /^https?:\/\//i.test(url),
  );
  const repositories = [
    { entry: manifest.repository, shorthand: true },
    { entry: metadata.repository, shorthand: true },
    { entry: manifest.bugs, shorthand: false },
    { entry: metadata.bugs, shorthand: false },
  ];
  let repo = "";
  let directory = "";
  for (const { entry, shorthand } of repositories) {
    const url = (typeof entry === "string" ? entry : entry?.url)?.trim();
    const match =
      typeof url === "string" &&
      (url.match(
        /^(?:(?:git\+)?(?:https?|git|ssh):\/\/(?:git@)?(?:www\.)?github\.com[:/]|(?:git@)?(?:www\.)?github\.com[:/])([\w-]+)\/([\w.-]+)(?:[/?#]|$)/i,
      ) ||
        (shorthand &&
          url.match(/^(?:github:)?([\w-]+)\/([\w.-]+)(?:#.*)?$/i)));
    if (!match) continue;
    const project = match[2].replace(/\.git$/i, "");
    if (!project || project === "." || project === "..") continue;
    const address = "https://github.com/" + match[1] + "/" + project;
    if (!repo) repo = address;
    if (
      repo === address &&
      typeof entry === "object" &&
      entry !== null &&
      "directory" in entry &&
      typeof entry.directory === "string" &&
      entry.directory
    ) {
      directory = entry.directory;
      break;
    }
  }
  const readme = [
    metadata.readme,
    manifest.readme,
    ...Object.values(tags).map((v) => metadata.versions[v]?.readme),
  ].find(hasReadme);
  const user = manifest._npmUser;
  const maintainers = [
    ...new Set(
      (metadata.maintainers ?? manifest.maintainers ?? [])
        .map((m) => m?.name)
        .filter(
          (n): n is string => typeof n === "string" && validName(n, "user"),
        ),
    ),
  ];
  const credit = manifest.author ?? metadata.author;
  const author =
    typeof credit === "string"
      ? credit.split(/[<(]/, 1)[0].trim()
      : credit?.name;
  const service = user?.trustedPublisher?.id;
  const { types, typings, main, type, exports, typesVersions } = manifest;
  const firstPublished =
    validDate(metadata.time?.created) ??
    Object.keys(metadata.versions)
      .map((v) => metadata.time?.[v])
      .filter((d): d is string => !!d && Number.isFinite(Date.parse(d)))
      .sort()[0];
  return {
    typeManifest: { types, typings, main, type, exports, typesVersions },
    description: [manifest.description, metadata.description]
      .map(cleanDescription)
      .find(Boolean),
    funding: fundingLinks(manifest.funding),
    hooks: installHooks(manifest.scripts, manifest.gypfile),
    license: manifest.license,
    firstPublished,
    published: validDate(metadata.time?.[version]),
    bin: manifest.bin,
    version,
    author,
    authorHandle:
      user?.name &&
      !service &&
      maintainers.includes(user.name) &&
      (author?.replace(/\s+/g, "").toLowerCase() === user.name.toLowerCase() ||
        (user.email &&
          user.email.toLowerCase() ===
            (typeof credit === "string"
              ? credit.match(/<([^>]+)>/)?.[1]
              : credit?.email
            )?.toLowerCase()))
        ? user.name
        : undefined,
    publisher: user?.name,
    service,
    maintainers,
    branches: dependencyBranches(manifest),
    repo,
    directory,
    home,
    readme,
  };
}

export type Manager = "npm" | "yarn" | "pnpm" | "bun" | "deno";
export type Location = "dependency" | "devDependency" | "global";
export function installCommand(
  name: string,
  manager: Manager,
  location: Location,
  remove: boolean,
  workspace: boolean,
) {
  const global = location === "global";
  const dev = location === "devDependency" && !remove;
  const scoped = workspace && !global;
  if (manager === "bun")
    return [
      "bun",
      remove ? "remove" : "add",
      global ? "-g" : "",
      dev ? "-d" : "",
      name,
    ]
      .filter(Boolean)
      .join(" ");
  if (manager === "deno")
    return [
      "deno",
      remove ? "remove" : "add",
      dev ? "--dev" : "",
      (remove ? "" : "npm:") + name,
    ]
      .filter(Boolean)
      .join(" ");
  if (manager === "yarn") {
    return [
      "yarn",
      scoped && "workspace <workspace-name>",
      global && "global",
      remove ? "remove" : "add",
      name,
      dev && "-D",
    ]
      .filter(Boolean)
      .join(" ");
  }
  const verb =
    manager === "npm" ? (remove ? "r" : "i") : remove ? "remove" : "add";
  const filter =
    manager === "npm"
      ? "--workspace=<workspace-name>"
      : "--filter <workspace-name>";
  return [manager, verb, dev && "-D", global && "-g", name, scoped && filter]
    .filter(Boolean)
    .join(" ");
}

export function executables(name: string, bin: Manifest["bin"]) {
  const unscoped = name.split("/").at(-1)!;
  const entries =
    typeof bin === "string" ? [[unscoped, bin]] : Object.entries(bin ?? {});
  const valid = entries.filter(
    ([key, path]) =>
      /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(key) &&
      typeof path === "string" &&
      path,
  );
  const inferred =
    new Set(entries.map(([, path]) => path)).size === 1
      ? entries[0]?.[0]
      : valid.find(([key]) => key === unscoped)?.[0];
  const names = valid.map(([key]) => key);
  return {
    names,
    inferred: names.includes(inferred ?? "") ? inferred : undefined,
  };
}
