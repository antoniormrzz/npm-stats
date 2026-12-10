import parseSemver from "semver/functions/parse.js";
import type { Metadata } from "./packages.ts";
import {
  dependencyBranches,
  type DependencyBranch,
  type ManifestDependencies,
} from "./dependencies.ts";

export function declarations(m: ManifestDependencies) {
  const sorted = (values: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(values)
        .filter(([, v]) => typeof v === "string")
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
  return {
    dependencies: sorted(m.dependencies ?? {}),
    optionalDependencies: sorted(m.optionalDependencies ?? {}),
    peerDependencies: sorted(m.peerDependencies ?? {}),
    peerDependenciesMeta: Object.fromEntries(
      Object.keys(m.peerDependenciesMeta ?? {})
        .filter((k) => m.peerDependenciesMeta?.[k]?.optional === true)
        .sort()
        .map((k) => [k, { optional: true }]),
    ),
  };
}
export type Snapshot = ReturnType<typeof declarations>;
export type Release = { version: string; date?: string; snapshot: number };
export type Catalog = { releases: Release[]; snapshots: Snapshot[] | null };
export const prerelease = (v: string) => v.split("+")[0].includes("-");
export function releaseIndex(pack: Metadata): Release[] {
  return Object.keys(pack.versions)
    .map((version) => {
      const date = pack.time?.[version];
      return {
        parsed: parseSemver(version, true),
        release: {
          version,
          date: date && Number.isFinite(Date.parse(date)) ? date : undefined,
          snapshot: -1,
        },
      };
    })
    .sort((a, b) => {
      if (a.parsed && b.parsed) {
        const order = a.parsed.compare(b.parsed);
        if (order !== 0) return order;
      } else if (a.parsed || b.parsed) {
        // Keep non-SemVer legacy versions ordered before valid SemVer for strict transitivity.
        return a.parsed ? 1 : -1;
      }
      const byDate = (a.release.date ?? "").localeCompare(b.release.date ?? "");
      if (byDate !== 0) return byDate;
      return a.release.version < b.release.version
        ? -1
        : a.release.version > b.release.version
          ? 1
          : 0;
    })
    .map((entry) => entry.release);
}
export function releaseCatalog(
  pack: Metadata,
  limit = 512 * 1024,
  index = releaseIndex(pack),
): Catalog {
  const releases = index.map((r) => ({ ...r }));
  const snapshots: Snapshot[] = [],
    known = new Map<string, number>(),
    encoder = new TextEncoder();
  let bytes = encoder.encode(JSON.stringify(releases)).length + 64;
  for (const r of releases) {
    const snapshot = declarations(pack.versions[r.version]),
      key = JSON.stringify(snapshot);
    const existing = known.get(key);
    if (existing !== undefined) {
      r.snapshot = existing;
      continue;
    }
    bytes += encoder.encode(key).length + 4;
    if (bytes > limit)
      return {
        releases: releases.map((r) => ({ ...r, snapshot: -1 })),
        snapshots: null,
      };
    r.snapshot = snapshots.length;
    known.set(key, r.snapshot);
    snapshots.push(snapshot);
  }
  return { releases, snapshots };
}
export function changes(
  before: ManifestDependencies,
  after: ManifestDependencies,
) {
  function entries(m: ManifestDependencies) {
    const result = new Map<string, string>();
    for (const [name, range] of Object.entries({
      ...m.dependencies,
      ...m.optionalDependencies,
    }))
      result.set(
        name + " (runtime)",
        range +
          (Object.hasOwn(m.optionalDependencies ?? {}, name)
            ? " · optional"
            : " · required"),
      );
    for (const [name, range] of Object.entries(m.peerDependencies ?? {}))
      result.set(
        name + " (peer)",
        range +
          (m.peerDependenciesMeta?.[name]?.optional
            ? " · optional"
            : " · required"),
      );
    return result;
  }
  const a = entries(before),
    b = entries(after);
  return [...new Set([...a.keys(), ...b.keys()])]
    .sort()
    .filter((k) => a.get(k) !== b.get(k))
    .map((name) => ({ name, before: a.get(name), after: b.get(name) }));
}

export function releasePair(
  index: Release[],
  version: string,
  includePre: boolean,
) {
  const releases = index.filter(
    (r) => includePre || !prerelease(r.version) || r.version === version,
  );
  const i = releases.findIndex((r) => r.version === version);
  return { selected: releases[i], previous: releases[i - 1] };
}
export type ReleaseGraph = {
  version: string;
  date?: string;
  previous?: string;
  branches: DependencyBranch[];
  diff?: { total: number; entries: ReturnType<typeof changes> };
};
export function releaseGraph(
  selected: Release,
  current: Snapshot,
  previous?: Release,
  prior?: Snapshot,
): ReleaseGraph {
  return {
    version: selected.version,
    date: selected.date,
    previous: previous?.version,
    branches: dependencyBranches(current),
    diff: prior ? releaseDiff(prior, current) : undefined,
  };
}

export function releaseDiff(prior: Snapshot, current: Snapshot) {
  const delta = changes(prior, current);
  const brief = (text?: string) =>
    text && text.length > 160 ? text.slice(0, 159) + "…" : text;
  return {
    total: delta.length,
    entries: delta.slice(0, 200).map((d) => ({
      name: d.name,
      before: brief(d.before),
      after: brief(d.after),
    })),
  };
}

const versionNumber = "(?:0|[1-9][0-9]*)";
const prereleaseId = "(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][A-Za-z0-9-]*)";
const versionFormat = new RegExp(
  "^" +
    versionNumber +
    "(?:\\." +
    versionNumber +
    "){2}(?:-" +
    prereleaseId +
    "(?:\\." +
    prereleaseId +
    ")*)?(?:\\+[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)*)?$",
);

// Accept an exact historical registry key even when it predates current semver syntax.
export function releaseVersionError(
  version: string,
  published: ReadonlySet<string>,
): string | undefined {
  if (published.has(version)) return;
  return versionFormat.test(version)
    ? "Version not published for this package."
    : "Enter a full version, such as 3.6.1 or 3.6.1-beta.2.";
}
