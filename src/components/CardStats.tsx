import { useEffect, useState } from "react";
import { readJson } from "../client/history";
import { periods, type Period } from "../domain/packages";
import { buckets, normalizeHistory, type Window } from "../domain/statistics";
import StockPlot from "./StockPlot";

export default function CardStats({
  api,
  name,
  period,
  count,
  range,
}: {
  api: string;
  name: string;
  period: Period;
  count?: number;
  range?: Window;
}) {
  const [history, setHistory] = useState<ReturnType<
    typeof normalizeHistory
  > | null>();
  const downloadWindow = range ? range.start + ":" + range.end : period;
  useEffect(() => {
    const controller = new AbortController();
    const url =
      api +
      "/downloads/range/" +
      downloadWindow +
      "/" +
      encodeURIComponent(name);
    void readJson(url, controller.signal)
      .then((data) => setHistory(normalizeHistory(data, period)))
      .catch(() => {
        if (!controller.signal.aborted) setHistory(null);
      });
    return () => controller.abort();
  }, [api, name, period, downloadWindow]);

  const total = count ?? history?.total;
  return (
    <>
      <p className="card-downloads">
        {periods[period]} downloads:{" "}
        <strong>{total == null ? "—" : total.toLocaleString("en-US")}</strong>
      </p>
      <div className="card-chart" data-period={period}>
        {history ? (
          <StockPlot
            compact
            rows={buckets(history.series, period, history.range)}
            period={period}
            name={name}
            aggregate={false}
          />
        ) : (
          <p className="chart-message">
            {history === null
              ? "Download history unavailable."
              : "Loading chart…"}
          </p>
        )}
      </div>
    </>
  );
}
