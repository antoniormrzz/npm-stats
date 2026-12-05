import { normalizeHistory, shiftDate } from "./statistics.ts";
import type { Period } from "./packages.ts";

export function cdnHistory(payload: unknown, period: Period) {
  if (
    !payload ||
    typeof payload !== "object" ||
    !("hits" in payload) ||
    !payload.hits ||
    typeof payload.hits !== "object" ||
    !("dates" in payload.hits)
  )
    throw Error("Missing CDN hits");
  const dates = payload.hits.dates;
  if (!dates || typeof dates !== "object" || Array.isArray(dates))
    throw Error("Missing CDN dates");
  const days = Object.keys(dates).sort();
  const end = days.at(-1);
  if (!end) throw Error("No daily observations");
  const history = normalizeHistory(
    {
      start: days[0],
      end,
      downloads: Object.entries(dates).map(([day, downloads]) => ({
        day,
        downloads,
      })),
    },
    "last-year",
  );
  const span = {
    "last-day": 1,
    "last-week": 7,
    "last-month": 30,
    "last-year": 365,
  }[period];
  const range = { start: shiftDate(end, 1 - span), end };
  const series = history.series.filter((r) => r.day >= range.start);
  return {
    range,
    series,
    total:
      series.length === span
        ? series.reduce((n, r) => n + r.downloads, 0)
        : null,
    all: history.series,
  };
}
