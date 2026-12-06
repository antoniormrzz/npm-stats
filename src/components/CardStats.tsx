import { useEffect, useState } from "react";
import { cardHistory } from "../client/history";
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
  const start = range?.start,
    end = range?.end;
  useEffect(() => {
    const controller = new AbortController();
    void cardHistory(
      api,
      name,
      period,
      start && end ? { start, end } : undefined,
      controller.signal,
    )
      .then((data) => {
        if (!controller.signal.aborted) setHistory(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setHistory(null);
      });
    return () => controller.abort();
  }, [api, name, period, start, end]);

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
