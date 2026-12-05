import { useEffect, useState } from "react";
import { readJson } from "../client/history";
import { periods, type Period } from "../domain/packages";
import {
  normalizeHistory,
  rollingDownloads,
  shiftDate,
} from "../domain/statistics";

export default function CardStats({
  api,
  name,
  period,
  count,
  end,
}: {
  api: string;
  name: string;
  period: Period;
  count?: number;
  end?: string;
}) {
  const [totals, setTotals] = useState<ReturnType<typeof rollingDownloads>>();
  useEffect(() => {
    const controller = new AbortController();
    // Match the date of the already-rendered total when it came from a cached snapshot.
    const range = end ? shiftDate(end, -364) + ":" + end : "last-year";
    const url =
      api + "/downloads/range/" + range + "/" + encodeURIComponent(name);
    void readJson(url, controller.signal)
      .then((data) =>
        setTotals(rollingDownloads(normalizeHistory(data, "last-year"))),
      )
      .catch(() => {
        if (!controller.signal.aborted) setTotals({});
      });
    return () => controller.abort();
  }, [api, name, end]);

  return (
    <dl className="card-downloads" aria-label="Package downloads">
      {(Object.keys(periods) as Period[]).map((window) => {
        const value =
          window === period ? (count ?? totals?.[window]) : totals?.[window];
        return (
          <div
            key={window}
            data-period={window}
            data-selected={window === period || undefined}
          >
            <dt>{periods[window]}</dt>
            <dd>
              {value === undefined ? (
                <>
                  <span aria-hidden="true">—</span>
                  <span className="sr-only">
                    {totals ? "Unavailable" : "Pending"}
                  </span>
                </>
              ) : (
                value.toLocaleString("en-US")
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
