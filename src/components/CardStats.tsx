import { useEffect, useState } from "react";
import Chart from "./Chart";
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
}: {
  api: string;
  name: string;
  period: Period;
}) {
  const [series, setSeries] = useState<Download[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const result = await fetch(
          api + "/downloads/range/" + period + "/" + encodeURIComponent(name),
          { signal: controller.signal },
        );
        if (!result.ok) throw new Error("Downloads unavailable");
        const data = await result.json();
        if (!Array.isArray(data.downloads)) throw new Error("Missing series");
        setSeries(data.downloads);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [api, name, period]);
  if (failed) return <p role="status">Download history unavailable.</p>;
  if (!series) return <p role="status">Loading downloads…</p>;
  return (
    <>
      <p>
        Total downloads:{" "}
        <strong>{downloadTotal(series).toLocaleString("en-US")}</strong>
      </p>
      {period !== "last-day" && (
        <Chart
          name={name}
          series={displaySeries(series, period)}
          period={period}
          height={82}
        />
      )}
    </>
  );
}
