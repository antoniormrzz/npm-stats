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
  const canonical = detailUrl("package", name, period);
  if (
    !release &&
    !url.searchParams.has("activeTab") &&
    url.pathname === canonical.split("?")[0]
  )
    return;
  const selected = release || url.searchParams.get("depVersion");
  const tab = url.searchParams.get("activeTab");
  const anchor =
    selected || tab === "dependencies"
      ? "#dependencies"
      : tab === "readme"
        ? "#readme"
        : "";
  const pre = url.searchParams.get("pre") === "1" ? "&pre=1" : "";
  const from = selected && url.searchParams.get("depFrom");
  return (
    canonical +
    (selected ? "&depVersion=" + encodeURIComponent(selected) + pre : "") +
    (from ? "&depFrom=" + encodeURIComponent(from) : "") +
    anchor
  );
}
