import { useEffect, useState } from "react";
import { readJson } from "../client/history";
import { buckets } from "../domain/statistics";
import type { Period } from "../domain/packages";

type Hits = { total: number; dates: Record<string, number> };
export default function CdnHits({
  name,
  period,
}: {
  name: string;
  period: Period;
}) {
  const [open, setOpen] = useState(false),
    [hits, setHits] = useState<Hits>(),
    [failed, setFailed] = useState(false),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open || hits) return;
    const ctrl = new AbortController();
    const path = name
      .split("/")
      .map((s) => encodeURIComponent(s).replace("%40", "@"))
      .join("/");
    readJson<{ hits: Hits }>(
      "https://data.jsdelivr.com/v1/stats/packages/npm/" +
        path +
        "?period=" +
        period.slice(5),
      ctrl.signal,
    )
      .then(({ hits }) => {
        if (!hits?.dates || !Number.isSafeInteger(hits.total))
          throw Error("Missing usage data");
        setHits(hits);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setFailed(true);
      });
    return () => ctrl.abort();
  }, [open, hits, name, period, attempt]);
  const dates = Object.keys(hits?.dates ?? {}).sort(),
    start = dates[0],
    end = dates.at(-1);
  return (
    <details
      className="cdn-stats"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>jsDelivr CDN hits</summary>
      {failed ? (
        <p>
          CDN statistics unavailable.{" "}
          <button
            onClick={() => {
              setFailed(false);
              setAttempt(attempt + 1);
            }}
          >
            Retry CDN stats
          </button>
        </p>
      ) : hits ? (
        <>
          <strong>{hits.total.toLocaleString("en-US")} CDN hits</strong>
          {start && end ? (
            <>
              <p>
                {start} through {end}
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Period</th>
                    <th>Hits</th>
                  </tr>
                </thead>
                <tbody>
                  {buckets(
                    dates.map((day) => ({ day, downloads: hits.dates[day] })),
                    period,
                    { start, end },
                  ).map((row) => (
                    <tr key={row.start}>
                      <td>
                        {period === "last-year"
                          ? row.start.slice(0, 7)
                          : row.start}
                      </td>
                      <td>
                        {row.downloads?.toLocaleString("en-US") ??
                          "Unavailable"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : (
            <p>No dated usage reported.</p>
          )}
        </>
      ) : (
        <p>Loading CDN usage…</p>
      )}
    </details>
  );
}
