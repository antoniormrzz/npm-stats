import { buckets, trendBuckets } from "./statistics.ts";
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
export function detailUrl(kind: Kind, name: string, period: Period, page = 1) {
  const query = new URLSearchParams({ period });
  if (page > 1) query.set("page", String(page));
  return "/" + kind + "/" + encodeURIComponent(name) + "?" + query;
}
export function pageOf(value: string | null) {
  if (value === null) return 1;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}
export function pageItems<T>(items: T[], page: number) {
  return items.slice((page - 1) * 10, page * 10);
}
export function groupsOf<T>(items: T[], size: number) {
  const groups: T[][] = [];
  for (let i = 0; i < items.length; i += size)
    groups.push(items.slice(i, i + size));
  return groups;
}
const monthFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
export function countLabel(day: string, period: Period) {
  return period === "last-year" ? monthFormat.format(new Date(day)) : day;
}
export function displaySeries(series: Download[], period: Period) {
  if (period !== "last-year" || !series.length) return series;
  const range = { start: series[0].day, end: series[series.length - 1].day };
  return trendBuckets(buckets(series, period, range), period).map((row) => ({
    day: row.start,
    downloads: row.downloads,
  }));
}
export function hasReadme(text: unknown): text is string {
  return (
    typeof text === "string" &&
    !!text.trim() &&
    !/^ERROR: No README data found!?$/i.test(text.trim())
  );
}
export const downloadTotal = (series: Download[]) =>
  series.reduce((n, v) => n + v.downloads, 0);
type Point = { downloads: number };
export function pointTotal(points: Point | Record<string, Point | null>) {
  if (typeof points.downloads === "number") return points.downloads;
  return Object.values(points).reduce<number>(
    (n, p) => n + (p?.downloads ?? 0),
    0,
  );
}

type Manifest = ManifestDependencies & {
  author?: { name?: string } | string;
  maintainers?: { name?: string }[];
  readme?: string;
  homepage?: string;
  repository?: { url?: string } | string;
  bugs?: { url?: string };
  _npmUser?: { name?: string; trustedPublisher?: { id?: string } };
};
export type Metadata = Manifest & {
  readmeFilename?: string;
  "dist-tags": Record<string, string>;
  versions: Record<string, Manifest>;
};
export function packageInfo(metadata: Metadata) {
  const tags = metadata["dist-tags"];
  const version = tags.latest || tags.beta;
  const manifest = metadata.versions[version];
  if (!manifest) throw new Error("Missing published version");
  const home = [metadata.homepage, manifest.homepage].find(
    (url) => url && /^https?:\/\//i.test(url),
  );
  const repositories = [
    manifest.repository,
    metadata.repository,
    manifest.bugs,
    metadata.bugs,
  ];
  let repo = "";
  for (const entry of repositories) {
    const url = typeof entry === "string" ? entry : entry?.url;
    const match = url?.match(/github\.com[:/]([\w.-]+)\/([\w.-]+)/i);
    if (match) {
      repo =
        "https://github.com/" + match[1] + "/" + match[2].replace(/\.git$/, "");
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
  return {
    version,
    author,
    publisher: user?.name,
    service,
    maintainers,
    branches: dependencyBranches(manifest),
    repo,
    home,
    readme,
  };
}

export type Manager = "npm" | "yarn" | "pnpm";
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
