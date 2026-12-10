import { cleanDescription, validName } from "../domain/packages";
import type { Listing } from "../domain/listings";
import { orderedPackages, userCandidate } from "../domain/search";
import { Missing, registry, registryResponse } from "./npm";
import { boundedText } from "./response-body";
import { searchCache } from "./search-cache";

type SearchPage = { total: number; packages: Listing[] };
type RegistryHits = {
  total: number;
  objects: { package: Listing & { maintainers?: { username: string }[] } }[];
};
const ttl = (found: boolean) => (found ? 300_000 : 30_000);
const pages = searchCache<SearchPage>((page) => ttl(page.total > 0));
const users = searchCache<string | null>((user) => ttl(user !== null));
const packages = searchCache<boolean>(ttl);
const deadline = Math.min(
  Number(process.env.NPMSTATS_TIMEOUT_MS) || 3000,
  3000,
);

async function hits(
  text: string,
  size: number,
  from: number,
  signal: AbortSignal,
): Promise<RegistryHits> {
  const params = new URLSearchParams({
    text,
    size: String(size),
    from: String(from),
  });
  const response = await registryResponse(registry + "/-/v1/search?" + params, {
    signal,
  });
  return JSON.parse(await boundedText(response, 1024 * 1024));
}
function searchPackages(q: string, page: number, signal: AbortSignal) {
  return pages.read(JSON.stringify([q, page]), signal, async (shared) => {
    const result = await hits(q, 20, (page - 1) * 20, shared);
    const packages = result.objects
      .map(({ package: p }) => p)
      .filter((p) => validName(p.name, "package"))
      .map(({ name, description }) => ({
        name,
        description: cleanDescription(description),
      }));
    return { total: result.total, packages: orderedPackages(q, packages) };
  });
}
async function exactUser(q: string, signal: AbortSignal) {
  const name = userCandidate(q);
  if (!name) return null;
  return users.read(name, signal, async (shared) => {
    const result = await hits("maintainer:" + name, 1, 0, shared);
    return result.objects[0]?.package.maintainers?.some(
      (m) => m.username === name,
    )
      ? name
      : null;
  });
}
export async function exactPackage(q: string, signal: AbortSignal) {
  if (!validName(q, "package")) return false;
  if (pages.peek(JSON.stringify([q, 1]))?.packages.some((p) => p.name === q))
    return true;
  return packages.read(q, signal, async (shared) => {
    try {
      await registryResponse(registry + "/" + encodeURIComponent(q), {
        method: "HEAD",
        signal: shared,
      });
      return true;
    } catch (error) {
      if (error instanceof Missing) return false;
      throw error;
    }
  });
}
// Node 24 supports AbortSignal.any; the project’s TypeScript DOM library predates it.
const nodeSignals = AbortSignal as typeof AbortSignal & {
  any(signals: AbortSignal[]): AbortSignal;
};
export const searchSignal = (signal: AbortSignal) =>
  nodeSignals.any([signal, AbortSignal.timeout(deadline)]);
export async function searchRegistry(
  q: string,
  page: number,
  signal: AbortSignal,
  checkExact = true,
) {
  const lookupPackages = async () => {
    const results = await searchPackages(q, page, signal).catch(
      () => undefined,
    );
    let extraPackage = false;
    let exactUnavailable = false;
    // An exact name may be missing from the keyword index. Keep it separate from paginated totals.
    if (
      page === 1 &&
      checkExact &&
      !results?.packages.some((p) => p.name === q)
    ) {
      try {
        extraPackage = await exactPackage(q, signal);
      } catch {
        exactUnavailable = true;
      }
    }
    return { results, extraPackage, exactUnavailable };
  };
  const [packages, user] = await Promise.all([
    lookupPackages(),
    exactUser(q, signal).catch(() => undefined),
  ]);
  return {
    ...packages,
    user: user ?? null,
    userUnavailable: user === undefined,
  };
}
