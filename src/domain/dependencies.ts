export type ManifestDependencies = {
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
};
export function dependencyBranches(manifest: ManifestDependencies) {
  const runtime = {
    ...manifest.dependencies,
    ...manifest.optionalDependencies,
  };
  const groups = [
    {
      label: "Runtime dependencies",
      type: "runtime",
      shown: 9,
      entries: runtime,
    },
    {
      label: "Peer dependencies",
      type: "peers",
      shown: 3,
      entries: manifest.peerDependencies ?? {},
    },
  ];
  return groups
    .map(({ entries, ...group }) => {
      const names = Object.keys(entries).sort();
      const nodes = names.slice(0, group.shown + 200).map((name) => {
        const range = typeof entries[name] === "string" ? entries[name] : "";
        const alias = /^npm:((?:@[^/]+\/)?[^@/]+)(?:@|$)/.exec(range);
        return {
          name,
          target: alias?.[1] ?? name,
          range: range.slice(0, 160),
          optional:
            group.type === "runtime"
              ? Object.hasOwn(manifest.optionalDependencies ?? {}, name)
              : manifest.peerDependenciesMeta?.[name]?.optional === true,
        };
      });
      return { ...group, total: names.length, nodes };
    })
    .filter((branch) => branch.total > 0);
}
