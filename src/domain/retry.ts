export function retryAfterTime(header: string | null, now: number) {
  const value = header?.trim() ?? "";
  if (/^\d+$/.test(value)) return now + Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? date : now + 30_000;
}
