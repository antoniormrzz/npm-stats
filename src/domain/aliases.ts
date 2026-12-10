import { detailUrl, periodOf, validName } from "./packages.ts";

export function npmAlias(url: URL) {
  const period = periodOf(url.searchParams.get("period"));
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return;
  }
  const user = /^\/~([^/]+)\/?$/.exec(path)?.[1];
  if (user && validName(user, "user")) return detailUrl("user", user, period);
  const match = /^\/package\/((?:@[^/]+\/)?[^/]+)(?:\/v\/([^/]+))?\/?$/.exec(
    path,
  );
  if (!match || !validName(match[1], "package")) return;
  const [, name, release] = match;
  const canonicalPath = detailUrl("package", name, "last-month");
  if (
    !release &&
    !url.searchParams.has("activeTab") &&
    url.pathname === canonicalPath
  )
    return;
  const selected = release || url.searchParams.get("depVersion") || undefined;
  const tab = url.searchParams.get("activeTab");
  const anchor =
    selected || tab === "dependencies"
      ? "#dependencies"
      : tab === "readme"
        ? "#readme"
        : "";
  const pre =
    selected && url.searchParams.get("pre") === "1" ? "1" : undefined;
  const from = (selected && url.searchParams.get("depFrom")) || undefined;
  const source =
    url.searchParams.get("source") === "jsdelivr" ? "jsdelivr" : undefined;
  return (
    detailUrl("package", name, period, 1, {
      source,
      depVersion: selected,
      pre,
      depFrom: from,
    }) + anchor
  );
}
