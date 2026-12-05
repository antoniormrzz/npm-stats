import { lazy, Suspense, useEffect, useState } from "react";
import { readJson } from "../client/history";
const Chart = lazy(() => import("./Chart"));
import {
  displaySeries,
  downloadTotal,
  type Download,
  type Period,
} from "../domain/packages";

export default function CardStats({
  api,
  name,
  period,
  measured,
}: {
  api: string;
  name: string;
  period: Period;
  measured?: number;
}) {
  const [series, setSeries] = useState<Download[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (period === "last-day" && measured !== undefined) return;
    const controller = new AbortController();
    async function load() {
      try {
        const data = await readJson<{ downloads: Download[] }>(
          api + "/downloads/range/" + period + "/" + encodeURIComponent(name),
          controller.signal,
        );
        if (!Array.isArray(data.downloads)) throw new Error("Missing series");
        setSeries(data.downloads);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [api, name, period, measured]);
  const total = measured ?? (series ? downloadTotal(series) : undefined);
  return (
    <>
      {total !== undefined && (
        <p>
          Total downloads: <strong>{total.toLocaleString("en-US")}</strong>
        </p>
      )}
      {failed && <p>Download history unavailable.</p>}
      {!failed && total === undefined && (
        <p role="status">Loading downloads…</p>
      )}
      {series && period !== "last-day" && (
        <Suspense fallback={null}>
          <Chart
            name={name}
            series={displaySeries(series, period)}
            period={period}
            height={82}
          />
        </Suspense>
      )}
    </>
  );
}
