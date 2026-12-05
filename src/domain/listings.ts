export type Listing = {
  name: string;
  description?: string;
  version?: string;
  date?: string;
};

export const sortModes = {
  recent: "Recently published",
  downloads: "Most downloaded",
  name: "Name A–Z",
  registry: "Registry order",
};
export function listingOrder(value: string | null) {
  return value && Object.hasOwn(sortModes, value)
    ? (value as keyof typeof sortModes)
    : "recent";
}
export function orderListings(
  entries: Listing[],
  mode: keyof typeof sortModes,
  downloads: ReadonlyMap<string, number>,
) {
  if (mode === "recent")
    return entries.toSorted(
      (a, b) =>
        (Date.parse(b.date ?? "") || 0) - (Date.parse(a.date ?? "") || 0),
    );
  if (mode === "name")
    return entries.toSorted((a, b) => a.name.localeCompare(b.name, "en"));
  if (mode === "downloads")
    return entries.toSorted(
      (a, b) =>
        (downloads.get(b.name) ?? -1) - (downloads.get(a.name) ?? -1) ||
        (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    );
  return entries;
}
