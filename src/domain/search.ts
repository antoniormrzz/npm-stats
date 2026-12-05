import type { Listing } from "./listings.ts";
import { validName } from "./packages.ts";

export const normalizeQuery = (text: string) =>
  text.trim().replace(/\s+/g, " ");
export const maxQueryLength = 214;
export function userCandidate(query: string) {
  const name = query.replace(/^@/, "").toLowerCase();
  return validName(name, "user") ? name : null;
}
export function orderedPackages(query: string, packages: Listing[]) {
  const term = query.toLowerCase();
  const rank = (name: string) =>
    name === term ? 0 : name.startsWith(term) ? 1 : 2;
  const unique = new Map(packages.map((p) => [p.name, p]));
  return [...unique.values()].sort(
    (a, b) => rank(a.name.toLowerCase()) - rank(b.name.toLowerCase()),
  );
}
export type Suggestions = {
  user: string | null;
  packages: string[];
  partial: boolean;
};
