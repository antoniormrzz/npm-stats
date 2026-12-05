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

type RegistryAuthor = { name?: string; email?: string } | string;

export function maintainerCredit(
  handle: string,
  accountEmail: string,
  author?: RegistryAuthor,
) {
  const person =
    typeof author === "string"
      ? /^([^<(]+)<([^<>]+)>(?:\s*\([^)]*\))?\s*$/.exec(author)
      : undefined;
  const name = (
    typeof author === "string" ? person?.[1] : author?.name
  )?.trim();
  const email = (
    typeof author === "string" ? person?.[2] : author?.email
  )?.trim();
  if (
    !name ||
    !email ||
    email.toLowerCase() !== accountEmail.trim().toLowerCase()
  )
    return;
  if (
    name.replace(/^@/, "").toLowerCase() === handle.toLowerCase() ||
    name.length > 120 ||
    /https?:\/\/|@.+\.|[<>\p{Cc}]/u.test(name)
  )
    return;
  return name;
}
