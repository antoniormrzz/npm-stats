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

export type DependencyBranch = ReturnType<typeof dependencyBranches>[number];

// Keep the two dependency kinds on different wings where possible.
// Split a busy wing so a package with nine runtime dependencies still fits.
export function dependencyLayout(
  branches: DependencyBranch[],
  compact: boolean,
) {
  const items = branches.flatMap((branch) => {
    const leaves = branch.nodes
      .slice(0, branch.shown)
      .map((dep, index) => ({ branch, dep, index }));
    return branch.total > branch.shown
      ? [...leaves, { branch, dep: null, index: branch.shown }]
      : leaves;
  });
  const runtime = items.filter((item) => item.branch.type === "runtime").length;
  const half = Math.ceil(items.length / 2);
  const split =
    runtime && runtime < items.length && items.length <= 7
      ? runtime
      : runtime && runtime < items.length
        ? Math.max(half - 1, Math.min(half + 1, runtime))
        : half;
  return items.map((item, index) => {
    const left = index < split;
    const count = left ? split : items.length - split;
    const row = left ? index : index - split;
    const side = left ? -1 : 1;
    return {
      ...item,
      left,
      position: {
        x: side * (compact ? 105 : 272),
        y: compact ? 120 + row * 88 : (row - (count - 1) / 2) * 88,
      },
    };
  });
}
