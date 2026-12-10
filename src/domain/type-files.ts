import satisfies from "semver/functions/satisfies.js";
import validRange from "semver/ranges/valid.js";
import { declaresTypes, type TypeManifest } from "./type-evidence.ts";

const TS_VERSION = "5.8.0";
const isDeclarationOrTs = (path: string) => /\.(?:[cm]?ts|tsx)$/i.test(path);
const isJsFile = (path: string) => /\.(?:[cm]?js|jsx)$/i.test(path);
const ignoredExportExt = /\.(?:json|css|scss|less|svg|png|md)$/;

type Mode = "import" | "require";
type Pass = "types" | "js";

function normalizePackagePath(raw: string): string | undefined {
  if (!raw || raw.includes("\0")) return undefined;
  const parts = raw.replace(/\\/g, "/").split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!out.length) return undefined;
      out.pop();
    } else {
      out.push(part);
    }
  }
  return "/" + out.join("/");
}

function matchesTsRange(range: string): boolean | undefined {
  const trimmed = range.trim();
  if (!trimmed) return undefined;
  try {
    if (!validRange(trimmed, { loose: true })) return undefined;
    return satisfies(TS_VERSION, trimmed, { loose: true });
  } catch {
    return undefined;
  }
}

function resolveExactPath(
  pathSet: Set<string>,
  p: string,
  pass: Pass,
): string | undefined {
  if (p === "/") return undefined;
  if (pass === "js") return isJsFile(p) && pathSet.has(p) ? p : undefined;
  if (isDeclarationOrTs(p)) return pathSet.has(p) ? p : undefined;
  if (/\.mjs$/i.test(p)) {
    const base = p.slice(0, -4);
    for (const ext of [".d.mts", ".mts"])
      if (pathSet.has(base + ext)) return base + ext;
    return undefined;
  }
  if (/\.cjs$/i.test(p)) {
    const base = p.slice(0, -4);
    for (const ext of [".d.cts", ".cts"])
      if (pathSet.has(base + ext)) return base + ext;
    return undefined;
  }
  if (/\.js$/i.test(p)) {
    const base = p.slice(0, -3);
    for (const ext of [".d.ts", ".ts", ".tsx"])
      if (pathSet.has(base + ext)) return base + ext;
    return undefined;
  }
  if (/\.jsx$/i.test(p)) {
    const base = p.slice(0, -4);
    for (const ext of [".d.ts", ".tsx", ".ts"])
      if (pathSet.has(base + ext)) return base + ext;
    return undefined;
  }
  return undefined;
}

function resolveLegacyFile(
  pathSet: Set<string>,
  rawPath: string,
  pass: Pass,
): string | undefined {
  const p = normalizePackagePath(rawPath);
  if (!p) return undefined;
  const dir = p === "/" ? "" : p;
  if (pass === "types") {
    if (p !== "/") {
      const exact = resolveExactPath(pathSet, p, "types");
      if (exact) return exact;
      for (const ext of [".ts", ".tsx", ".d.ts"])
        if (pathSet.has(p + ext)) return p + ext;
    }
    for (const ext of ["/index.ts", "/index.tsx", "/index.d.ts"])
      if (pathSet.has(dir + ext)) return dir + ext;
    return undefined;
  }
  if (p !== "/") {
    if (isJsFile(p) && pathSet.has(p)) return p;
    for (const ext of [".js", ".jsx"]) if (pathSet.has(p + ext)) return p + ext;
  }
  for (const ext of ["/index.js", "/index.jsx"])
    if (pathSet.has(dir + ext)) return dir + ext;
  return undefined;
}

function matchPatternKey(
  keys: string[],
  target: string,
): { key: string; capture?: string } | undefined {
  if (keys.includes(target)) return { key: target };
  let best:
    | { key: string; prefixLen: number; suffixLen: number; capture: string }
    | undefined;
  for (const key of keys) {
    const star = key.indexOf("*");
    if (star !== -1) {
      if (key.indexOf("*", star + 1) !== -1) continue;
      const prefix = key.slice(0, star);
      const suffix = key.slice(star + 1);
      if (
        target.length >= prefix.length + suffix.length &&
        target.startsWith(prefix) &&
        target.endsWith(suffix)
      ) {
        if (
          !best ||
          prefix.length > best.prefixLen ||
          (prefix.length === best.prefixLen && suffix.length > best.suffixLen)
        ) {
          best = {
            key,
            prefixLen: prefix.length,
            suffixLen: suffix.length,
            capture: target.slice(prefix.length, target.length - suffix.length),
          };
        }
      }
      continue;
    }
    if (key.endsWith("/") && target.startsWith(key)) {
      if (!best || key.length > best.prefixLen) {
        best = {
          key,
          prefixLen: key.length,
          suffixLen: 0,
          capture: target.slice(key.length),
        };
      }
    }
  }
  return best ? { key: best.key, capture: best.capture } : undefined;
}

function resolveViaExports(
  pathSet: Set<string>,
  exportsValue: unknown,
  subpath: string,
  mode: Mode,
  pass: Pass,
  onUncertain: () => void,
): string | undefined {
  let target: unknown;
  let capture: string | undefined;

  if (typeof exportsValue === "string" || Array.isArray(exportsValue)) {
    if (subpath !== ".") return undefined;
    target = exportsValue;
  } else if (exportsValue && typeof exportsValue === "object") {
    const obj = exportsValue as Record<string, unknown>;
    const objKeys = Object.keys(obj);
    if (!objKeys.length) return undefined;
    const isSubpathMap = objKeys.some((k) => k === "." || k.startsWith("./"));
    if (!isSubpathMap) {
      if (subpath !== ".") return undefined;
      target = obj;
    } else {
      const dotKeys = objKeys.filter((k) => k === "." || k.startsWith("./"));
      const matched = matchPatternKey(dotKeys, subpath);
      if (!matched) return undefined;
      target = obj[matched.key];
      capture = matched.capture;
    }
  } else {
    return undefined;
  }

  function resolveTarget(value: unknown, depth: number): string | undefined {
    if (depth > 32) {
      onUncertain();
      return undefined;
    }
    if (value === null || value === undefined) return undefined;
    if (typeof value === "string") {
      if (!value.startsWith("./")) return undefined;
      const substituted =
        capture !== undefined
          ? value.includes("*")
            ? value.replaceAll("*", capture)
            : value.endsWith("/")
              ? value + capture
              : value
          : value;
      const p = normalizePackagePath(substituted);
      return p ? resolveExactPath(pathSet, p, pass) : undefined;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        const hit = resolveTarget(item, depth + 1);
        if (hit) return hit;
      }
      return undefined;
    }
    if (typeof value === "object") {
      for (const [cond, val] of Object.entries(value)) {
        let active =
          cond === "types" ||
          cond === mode ||
          cond === "node" ||
          cond === "default";
        if (!active && cond.startsWith("types@")) {
          const ok = matchesTsRange(cond.slice(6));
          if (ok === undefined) onUncertain();
          else active = ok;
        }
        if (!active) continue;
        const hit = resolveTarget(val, depth + 1);
        if (hit) return hit;
      }
    }
    return undefined;
  }

  return resolveTarget(target, 0);
}

function resolveTypesVersions(
  pathSet: Set<string>,
  typesVersions: unknown,
  basePath: string,
  onUncertain: () => void,
): { matchedKey: boolean; file?: string } {
  if (
    !typesVersions ||
    typeof typesVersions !== "object" ||
    Array.isArray(typesVersions)
  )
    return { matchedKey: false };
  for (const [rangeKey, pathsMap] of Object.entries(typesVersions)) {
    const ok = matchesTsRange(rangeKey);
    if (ok === undefined) {
      onUncertain();
      continue;
    }
    if (!ok) continue;
    // First matching TypeScript version range wins.
    if (!pathsMap || typeof pathsMap !== "object" || Array.isArray(pathsMap)) {
      onUncertain();
      return { matchedKey: true };
    }
    const map = pathsMap as Record<string, unknown>;
    const rel = basePath.replace(/^\.\//, "");
    const matched = matchPatternKey(Object.keys(map), rel);
    if (!matched) return { matchedKey: false };
    const targets = map[matched.key];
    if (!Array.isArray(targets)) {
      onUncertain();
      return { matchedKey: true };
    }
    for (const template of targets) {
      if (typeof template !== "string") continue;
      const candidate =
        matched.capture !== undefined
          ? template.replaceAll("*", matched.capture)
          : template;
      const hit = resolveLegacyFile(pathSet, candidate, "types");
      if (hit) return { matchedKey: true, file: hit };
    }
    return { matchedKey: true };
  }
  return { matchedKey: false };
}

function resolveLegacyRoot(
  pathSet: Set<string>,
  manifest: TypeManifest,
  pass: Pass,
  onUncertain: () => void,
): string | undefined {
  const typesField =
    typeof manifest.types === "string" && manifest.types.trim()
      ? manifest.types.trim()
      : undefined;
  const typingsField =
    typeof manifest.typings === "string" && manifest.typings.trim()
      ? manifest.typings.trim()
      : undefined;
  const mainField =
    typeof manifest.main === "string" && manifest.main.trim()
      ? manifest.main.trim()
      : undefined;

  if (pass === "types") {
    const base = typesField ?? typingsField ?? mainField ?? "index";
    const tv = resolveTypesVersions(
      pathSet,
      manifest.typesVersions,
      base,
      onUncertain,
    );
    if (tv.matchedKey) return tv.file;

    if (typesField || typingsField) {
      if (typesField) {
        const hit = resolveLegacyFile(pathSet, typesField, "types");
        if (hit) return hit;
      }
      if (typingsField) {
        const hit = resolveLegacyFile(pathSet, typingsField, "types");
        if (hit) return hit;
      }
      return resolveLegacyFile(pathSet, "/", "types");
    }
    if (mainField) {
      const hit = resolveLegacyFile(pathSet, mainField, "types");
      if (hit) return hit;
    }
    return resolveLegacyFile(pathSet, "/", "types");
  }

  // Pass 2 (JS fallback): mirrors TypeScript's NodeNext behavior where an
  // active typesVersions mapping that fails to resolve blocks main JS fallback.
  if (mainField) {
    const base = typesField ?? typingsField ?? mainField;
    const tv = resolveTypesVersions(
      pathSet,
      manifest.typesVersions,
      base,
      onUncertain,
    );
    if (tv.matchedKey) return undefined;
    const hit = resolveLegacyFile(pathSet, mainField, "js");
    if (hit) return hit;
  }
  return resolveLegacyFile(pathSet, "/", "js");
}

function resolveEntry(
  pathSet: Set<string>,
  manifest: TypeManifest,
  subpath: string,
  mode: Mode,
  onUncertain: () => void,
): string | undefined {
  const hasValidExports =
    (typeof manifest.exports === "string" && manifest.exports.length > 0) ||
    (manifest.exports !== null && typeof manifest.exports === "object");
  if (hasValidExports) {
    return (
      resolveViaExports(
        pathSet,
        manifest.exports,
        subpath,
        mode,
        "types",
        onUncertain,
      ) ??
      resolveViaExports(
        pathSet,
        manifest.exports,
        subpath,
        mode,
        "js",
        onUncertain,
      )
    );
  }
  if (subpath !== ".") return undefined;
  return (
    resolveLegacyRoot(pathSet, manifest, "types", onUncertain) ??
    resolveLegacyRoot(pathSet, manifest, "js", onUncertain)
  );
}

// Resolve against a virtual filesystem containing only published paths.
// Mirrors TypeScript's NodeNext resolution without bundling the tsc compiler.
export function bundledTypes(
  _name: string,
  manifest: TypeManifest,
  files: string[],
) {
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

  const pathSet = new Set(files);
  const keys =
    exports && typeof exports === "object" && !Array.isArray(exports)
      ? Object.keys(exports).filter(
          (key) => key === "." || key.startsWith("./"),
        )
      : [];
  const entries = new Set<string>();
  let uncertain = false,
    probes = 0;
  const markUncertain = () => {
    uncertain = true;
  };
  function targets(value: unknown, depth = 0): string[] {
    if (depth > 32) {
      uncertain = true;
      return [];
    }
    if (typeof value === "string") return [value];
    return value && typeof value === "object"
      ? Object.values(value).flatMap((v) => targets(v, depth + 1))
      : [];
  }
  examine: for (const key of keys.length ? keys : ["."]) {
    if (ignoredExportExt.test(key)) continue;
    if (entries.size >= 128) {
      uncertain = true;
      break;
    }
    if (!key.includes("*") && !key.endsWith("/")) {
      if (!keys.length || (exports as Record<string, unknown>)[key] !== null)
        entries.add(key);
      continue;
    }
    const value = (exports as Record<string, unknown>)[key];
    if (value === null) continue;
    let found = false;
    for (const target of targets(value)) {
      const normalizedTarget = target.replace(/^\./, "");
      let prefix: string;
      let suffix: string;
      if (key.endsWith("/") && !key.includes("*")) {
        if (!normalizedTarget.endsWith("/")) continue;
        prefix = normalizedTarget;
        suffix = "";
      } else {
        const starParts = normalizedTarget.split("*");
        if (starParts.length !== 2) {
          if (starParts.length > 2) uncertain = true;
          continue;
        }
        [prefix, suffix] = starParts;
      }
      for (const file of files) {
        if (++probes > 50000) {
          uncertain = true;
          break examine;
        }
        if (
          file.length >= prefix.length + suffix.length &&
          file.startsWith(prefix) &&
          file.endsWith(suffix)
        ) {
          const capture = file.slice(prefix.length, file.length - suffix.length);
          const expanded = key.endsWith("/") && !key.includes("*")
            ? key + capture
            : key.replace("*", capture);
          if (ignoredExportExt.test(expanded)) continue;
          entries.add(expanded);
          found = true;
          if (entries.size >= 128) break;
        }
      }
      if (entries.size >= 128) break;
    }
    if (!found || entries.size >= 128) uncertain = true;
    if (entries.size >= 128) break;
  }

  let typed = 0,
    examined = 0;
  for (const key of entries) {
    let available = false,
      missingMode = false;
    for (const mode of ["import", "require"] as const) {
      const resolved = resolveEntry(
        pathSet,
        manifest,
        key,
        mode,
        markUncertain,
      );
      if (!resolved) continue;
      if (isDeclarationOrTs(resolved)) available = true;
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
  if (
    !uncertain &&
    declaresTypes(manifest) &&
    files.some((f) => isDeclarationOrTs(f))
  ) {
    uncertain = true;
  }
  return uncertain ? "Unknown" : "No declarations found";
}
