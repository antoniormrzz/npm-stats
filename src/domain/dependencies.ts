export type ManifestDependencies = {
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
};
const slotsPerBranch = 10;
const overflowLimit = 200;

export function dependencyBranches(manifest: ManifestDependencies) {
  const runtime = {
    ...manifest.dependencies,
    ...manifest.optionalDependencies,
  };
  const groups = [
    {
      label: "Runtime dependencies",
      type: "runtime",
      entries: runtime,
    },
    {
      label: "Peer dependencies",
      type: "peers",
      entries: manifest.peerDependencies ?? {},
    },
  ].map((group) => ({ ...group, names: Object.keys(group.entries).sort() }));
  const spareSlots = groups.reduce(
    (sum, group) => sum + Math.max(0, slotsPerBranch - group.names.length),
    0,
  );
  return groups
    .map(({ entries, names, ...group }) => {
      const budget = slotsPerBranch + spareSlots;
      // An exact fit needs no overflow button. Only hidden names consume that slot.
      const shown = names.length > budget ? budget - 1 : names.length;
      const nodes = names.slice(0, shown + overflowLimit).map((name) => {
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
      return { ...group, shown, total: names.length, nodes };
    })
    .filter((branch) => branch.total > 0);
}

export type DependencyBranch = ReturnType<typeof dependencyBranches>[number];
export type ColumnLayout = "mobile" | "two" | "four";

// Keep the two dependency kinds on different wings where possible.
// Share the space when one kind would otherwise form a single tall column.
export function dependencyLayout(
  branches: DependencyBranch[],
  layout: ColumnLayout,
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
  const split =
    branches.length === 1
      ? Math.ceil(items.length / 2)
      : Math.max(
          items.length - slotsPerBranch,
          Math.min(slotsPerBranch, runtime),
        );
  return items.map((item, index) => {
    const left = index < split;
    const count = left ? split : items.length - split;
    const row = left ? index : index - split;
    const side = left ? -1 : 1;
    const stagger = layout === "four" && count > 5;
    const columnX = stagger && row % 2 === 1 ? 516 : 272;
    return {
      ...item,
      left,
      position: {
        x: side * (layout === "mobile" ? 105 : columnX),
        y:
          layout === "mobile"
            ? 120 + row * 88
            : (row - (count - 1) / 2) * (stagger ? 46 : 88),
      },
    };
  });
}
