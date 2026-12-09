import type { TypeManifest } from "./type-evidence.ts";

export function fundingLinks(funding: unknown) {
  const links = new Map<string, { href: string; label: string }>();
  for (const entry of Array.isArray(funding) ? funding : [funding]) {
    const raw = typeof entry === "string" ? entry : entry?.url;
    if (typeof raw !== "string" || !URL.canParse(raw)) continue;
    const url = new URL(raw);
    if (
      !["https:", "http:"].includes(url.protocol) ||
      url.username ||
      url.password
    )
      continue;
    links.set(url.href, {
      href: url.href,
      label: url.host + url.pathname.replace(/\/$/, ""),
    });
  }
  return [...links.values()];
}

export function installHooks(
  scripts?: Record<string, unknown>,
  gypfile?: boolean,
) {
  const hooks: { name: string; command: string }[] = [];
  for (const name of ["preinstall", "install", "postinstall"]) {
    const command = scripts?.[name];
    if (typeof command === "string" && command.trim())
      hooks.push({ name, command });
    else if (
      name === "install" &&
      gypfile === true &&
      !scripts?.preinstall &&
      !command
    )
      hooks.push({
        name: "install (npm default)",
        command: "node-gyp rebuild",
      });
  }
  return hooks;
}

export const browserProviders = ["jsDelivr", "esm.sh", "UNPKG"] as const;
export type BrowserProvider = (typeof browserProviders)[number];

export function browserImport(
  name: string,
  version: string,
  provider: BrowserProvider,
) {
  const spec = name + "@" + encodeURIComponent(version);
  const url =
    provider === "jsDelivr"
      ? "https://cdn.jsdelivr.net/npm/" + spec + "/+esm"
      : provider === "UNPKG"
        ? "https://esm.unpkg.com/" + spec
        : "https://esm.sh/" + spec;
  return 'import * as pkg from "' + url + '";';
}

export function offersRootImport(name: string, manifest: TypeManifest) {
  if (name.startsWith("@types/")) return false;
  function runtime(entry: unknown, depth = 0): boolean {
    if (depth > 32) return false;
    if (typeof entry === "string")
      return !!entry && !/\.d\.(ts|cts|mts)$/.test(entry);
    if (Array.isArray(entry)) return entry.some((v) => runtime(v, depth + 1));
    return (
      !!entry &&
      typeof entry === "object" &&
      Object.entries(entry).some(
        ([k, v]) => !/^types(?:@|$)/.test(k) && runtime(v, depth + 1),
      )
    );
  }
  const entry = manifest.exports;
  if (entry === undefined)
    return manifest.main === undefined || runtime(manifest.main);
  if (
    entry &&
    typeof entry === "object" &&
    Object.keys(entry).some((k) => k.startsWith("."))
  )
    return runtime((entry as Record<string, unknown>)["."]);
  return runtime(entry);
}
