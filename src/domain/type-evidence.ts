export type TypeManifest = {
  types?: string;
  typings?: string;
  main?: string;
  type?: string;
  exports?: unknown;
  typesVersions?: unknown;
};
export function declaresTypes(m: TypeManifest) {
  function typedExport(entry: unknown): boolean {
    if (typeof entry === "string") return /\.(?:[cm]?ts|tsx)$/.test(entry);
    if (!entry || typeof entry !== "object") return false;
    return Object.entries(entry).some(
      ([key, v]) => (/^types(?:@|$)/.test(key) && !!v) || typedExport(v),
    );
  }
  return Boolean(
    m.types || m.typings || m.typesVersions || typedExport(m.exports),
  );
}
export const communityName = (name: string) =>
  "@types/" + (name.startsWith("@") ? name.slice(1).replace("/", "__") : name);
