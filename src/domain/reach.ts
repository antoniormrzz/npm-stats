// Fixed lower bounds for the monthly downloads reported by npm registry search.
export const reachTiers = [
  { id: "legendary", label: "Legendary", minimum: 50_000_000_000 },
  { id: "gold", label: "Gold", minimum: 1_000_000_000 },
  { id: "silver", label: "Silver", minimum: 100_000_000 },
  { id: "bronze", label: "Bronze", minimum: 10_000_000 },
  { id: "iron", label: "Iron", minimum: 1_000_000 },
  { id: "wood", label: "Wood", minimum: 100_000 },
  { id: "unranked", label: "Unranked", minimum: 0 },
] as const;
export type ReachId = (typeof reachTiers)[number]["id"] | "unknown";

export function monthlyPortfolio(
  counts: ReadonlyMap<string, number | undefined>,
  expected: number,
) {
  if (!expected || counts.size !== expected) return;
  let total = 0;
  for (const downloads of counts.values()) {
    if (
      downloads === undefined ||
      !Number.isSafeInteger(downloads) ||
      downloads < 0
    )
      return;
    total += downloads;
  }
  return Number.isSafeInteger(total) ? total : undefined;
}

export function reachTier(total: number | undefined) {
  if (total === undefined || !Number.isSafeInteger(total) || total < 0)
    return { id: "unknown", label: "Tier unavailable" } as const;
  return reachTiers.find((tier) => total >= tier.minimum)!;
}
