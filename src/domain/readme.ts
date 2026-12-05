export function readmeResourceUrl(
  value: string | undefined,
  repo: string,
  image: boolean,
  directory = "",
) {
  if (!value || !repo || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value))
    return value;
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
