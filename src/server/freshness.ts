import { AsyncLocalStorage } from "node:async_hooks";

import { channel } from "node:diagnostics_channel";
const refreshEvents = channel("npmstats.refresh");

export type WorkerDataCache = {
  origin: string;
  open(): Promise<Pick<Cache, "match" | "put">>;
};
type Lifetime = {
  waitUntil(work: Promise<unknown>): void;
  dataCache?: WorkerDataCache;
};
export const currentLifetime = () => scope.getStore()?.lifetime;
type Scope = {
  until: number;
  lifetime?: Lifetime;
  pending?: Map<symbol, unknown>;
};
const scope = new AsyncLocalStorage<Scope>();

export async function measureFreshness<T>(
  load: () => Promise<T>,
  lifetime = scope.getStore()?.lifetime,
) {
  const current: Scope = {
    until: Infinity,
    lifetime,
    pending: scope.getStore()?.pending ?? (lifetime ? new Map() : undefined),
  };
  const value = await scope.run(current, load);
  return { value, until: current.until };
}
export function limitFreshness(until: number) {
  const current = scope.getStore();
  if (current) current.until = Math.min(current.until, until);
}
export function finishRefresh(work: Promise<unknown>) {
  const settled = work.catch(() => {});
  if (refreshEvents.hasSubscribers) refreshEvents.publish(settled);
  scope.getStore()?.lifetime?.waitUntil(settled);
}
// Completed data can cross Worker invocations. Promises tied to upstream I/O cannot.
export function pendingForRequest<T>(
  key: symbol,
  fallback: Map<string, T>,
): Map<string, T> {
  const maps = scope.getStore()?.pending;
  if (!maps) return fallback;
  if (!maps.has(key)) maps.set(key, new Map());
  return maps.get(key) as Map<string, T>;
}
