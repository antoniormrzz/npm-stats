import { detailUrl, nameFromPath } from "./packages.ts";
import { resolveSiteUrl } from "./links.ts";

const readmeExtensions = ["md", "markdown", "mdown", "mkd", "mkdn", "txt", ""];
export const readmeFilenamePattern =
  /^readme(?:\.(md|markdown|mdown|mkd|mkdn|txt))?$/i;

export function pickReadmeFile(paths: readonly unknown[]): string | undefined {
  let best: string | undefined;
  let bestRank = Infinity;
  for (const entry of paths) {
    if (typeof entry !== "string") continue;
    const name = entry.startsWith("/") ? entry.slice(1) : entry;
    if (!name || name.includes("/") || name.includes("\\") || name.length > 64)
      continue;
    const match = name.match(readmeFilenamePattern);
    if (!match) continue;
    const ext = (match[1] ?? "").toLowerCase();
    const rank =
      readmeExtensions.indexOf(ext) * 2 + (name === "README.md" ? 0 : 1);
    if (rank < bestRank || (rank === bestRank && best && name < best)) {
      best = name;
      bestRank = rank;
    }
  }
  return best;
}

export function readmeLinkUrl(
  href: string | undefined,
  currentPackage: string,
  repo: string,
  directory: string,
) {
  if (href?.startsWith("#")) return "#readme-" + href.slice(1);
  const resolved = readmeResourceUrl(href, repo, false, directory);
  if (!resolved) return resolved;
  const url = resolveSiteUrl(resolved);
  if (
    !url ||
    !["https:", "http:"].includes(url.protocol) ||
    !["www.npmjs.com", "npmjs.com"].includes(url.host) ||
    url.username ||
    url.password ||
    !url.pathname.startsWith("/package/")
  )
    return resolved;

  const name = nameFromPath(url.pathname, "package");
  if (!name || name === currentPackage) return resolved;

  // Keep npm destinations intact when the local page cannot show the same view.
  const tab = url.searchParams.get("activeTab");
  if (
    url.search &&
    (url.searchParams.size !== 1 ||
      (tab !== "readme" && tab !== "dependencies"))
  )
    return resolved;
  if (url.hash && url.hash !== "#readme" && url.hash !== "#dependencies")
    return resolved;
  if (tab && url.hash && url.hash !== "#" + tab) return resolved;
  return (
    detailUrl("package", name, "last-month") + (tab ? "#" + tab : url.hash)
  );
}

export function readmeResourceUrl(
  value: string | undefined,
  repo: string,
  image: boolean,
  directory = "",
) {
  if (!value) return undefined;
  const candidate = resolveSiteUrl(value);
  const allowed = image
    ? ["http:", "https:"]
    : ["http:", "https:", "mailto:", "irc:", "ircs:", "xmpp:"];
  if (!candidate || !allowed.includes(candidate.protocol)) return undefined;
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value)) {
    if (
      image &&
      (candidate.hostname === "github.com" ||
        candidate.hostname === "www.github.com") &&
      !candidate.port &&
      !candidate.username &&
      !candidate.password &&
      !candidate.search
    ) {
      const blob = candidate.pathname.match(
        /^\/([^/]+)\/([^/]+)\/blob\/(.+\/.+)$/,
      );
      if (
        blob &&
        blob[1] !== "." &&
        blob[1] !== ".." &&
        blob[2] !== "." &&
        blob[2] !== ".."
      ) {
        return (
          "https://raw.githubusercontent.com/" +
          blob[1] +
          "/" +
          blob[2] +
          "/" +
          blob[3] +
          candidate.hash
        );
      }
    }
    return value;
  }
  if (!repo) return value;
  const root = image
    ? repo.replace("github.com", "raw.githubusercontent.com") + "/HEAD/"
    : repo + "/blob/HEAD/";
  const path = directory
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");
  const base = path ? root + path + "/" : root;
  return URL.canParse(value, base) ? new URL(value, base).href : undefined;
}

// In srcset, commas inside a URL are data. A trailing comma or the comma
// following a descriptor ends the candidate.
export function readmeSrcSet(
  value: string | undefined,
  repo: string,
  directory: string,
) {
  if (!value) return undefined;
  const result: string[] = [];
  const tokens = /[^\s]+/g;
  let match;
  while ((match = tokens.exec(value))) {
    let url = match[0];
    let descriptor = "";
    if (url.endsWith(",")) {
      url = url.replace(/,+$/, "");
    } else {
      const comma = value.indexOf(",", tokens.lastIndex);
      const end = comma === -1 ? value.length : comma;
      descriptor = value.slice(tokens.lastIndex, end).trim();
      tokens.lastIndex = end + 1;
    }
    const src = readmeResourceUrl(url, repo, true, directory);
    if (!src || !URL.canParse(src, "https://npmstats.info")) continue;
    const { protocol } = new URL(src, "https://npmstats.info");
    if (protocol === "https:" || protocol === "http:")
      result.push(descriptor ? src + " " + descriptor : src);
  }
  return result.join(", ") || undefined;
}
