import ts from "typescript";
import type { TypeManifest } from "./type-evidence.ts";

// Resolve against a virtual filesystem containing only published paths. The compiler
// reads the manifest and probes file existence; package code is never loaded.
export function bundledTypes(
  name: string,
  manifest: TypeManifest,
  files: string[],
) {
  const root = "/node_modules/" + name;
  const paths = new Set(files.map((f) => root + f));
  const manifestPath = root + "/package.json";
  const options = {
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    module: ts.ModuleKind.NodeNext,
    types: [],
  };
  // Cold lookups can supply an entire registry manifest, including a README.
  // Only the same resolution fields kept by a warm package lookup belong here.
  const { types, typings, main, type, exports, typesVersions } = manifest;
  const manifestJson = JSON.stringify({
    types,
    typings,
    main,
    type,
    exports,
    typesVersions,
  });
  if (manifestJson.length > 64 * 1024) return "Unknown";
  const host: ts.ModuleResolutionHost = {
    fileExists: (path) => path === manifestPath || paths.has(path),
    readFile: (path) => (path === manifestPath ? manifestJson : undefined),
  };
  const keys =
    exports && typeof exports === "object"
      ? Object.keys(exports).filter(
          (key) => key === "." || key.startsWith("./"),
        )
      : [];
  const entries = new Set<string>();
  let uncertain = false,
    probes = 0;
  function targets(value: unknown): string[] {
    if (typeof value === "string") return [value];
    return value && typeof value === "object"
      ? Object.values(value).flatMap(targets)
      : [];
  }
  examine: for (const key of keys.length ? keys : ["."]) {
    if (/\.(?:json|css|scss|less|svg|png|md)$/.test(key)) continue;
    if (entries.size >= 128) {
      uncertain = true;
      break;
    }
    if (!key.includes("*")) {
      if (!keys.length || (exports as Record<string, unknown>)[key] !== null)
        entries.add(key);
      continue;
    }
    const value = (exports as Record<string, unknown>)[key];
    if (value === null) continue;
    let found = false;
    for (const target of targets(value)) {
      const [prefix, suffix] = target.replace(/^\./, "").split("*");
      if (suffix === undefined) continue;
      for (const file of files) {
        if (++probes > 50000) {
          uncertain = true;
          break examine;
        }
        if (file.startsWith(prefix) && file.endsWith(suffix)) {
          entries.add(
            key.replace(
              "*",
              file.slice(prefix.length, file.length - suffix.length),
            ),
          );
          found = true;
          if (entries.size >= 128) break;
        }
      }
      if (entries.size >= 128) break;
    }
    if (!found || entries.size >= 128) uncertain = true;
    if (entries.size >= 128) break;
  }
  const cache = ts.createModuleResolutionCache("/", (s) => s, options);
  let typed = 0,
    examined = 0;
  for (const key of entries) {
    const spec = key === "." ? name : name + key.slice(1);
    let available = false,
      missingMode = false;
    for (const mode of [
      ts.ModuleKind.ESNext,
      ts.ModuleKind.CommonJS,
    ] as const) {
      const mod = ts.resolveModuleName(
        spec,
        "/consumer.ts",
        options,
        host,
        cache,
        undefined,
        mode,
      ).resolvedModule;
      if (!mod) continue;
      if (/\.(?:[cm]?ts|tsx)$/.test(mod.resolvedFileName)) available = true;
      else missingMode = true;
    }
    if (available) typed++;
    if (available && missingMode) uncertain = true;
    examined++;
  }
  if (typed)
    return typed === examined && !uncertain
      ? "Bundled types"
      : "Types for some entry points";
  return uncertain ? "Unknown" : "No declarations found";
}
