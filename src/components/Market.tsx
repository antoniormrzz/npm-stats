import { useEffect, useMemo, useState } from "react";
import type { Download, Period } from "../domain/packages";
import {
  buckets,
  change28,
  shiftDate,
  type Window,
} from "../domain/statistics";
import { history } from "../client/history";
import StockPlot from "./StockPlot";

type Props = {
  name: string;
  names: string[];
  range: Window;
  period: Period;
  api: string;
  initial?: Download[];
  cdnSeries?: Download[];
};
export default function Market({
  name,
  names,
  range,
  period,
  api,
  initial,
  cdnSeries,
}: Props) {
  const [more, setMore] = useState<Download[]>(),
    [failed, setFailed] = useState(false),
    [attempt, setAttempt] = useState(0);
  const comparisonStart = shiftDate(range.end, -55);
  useEffect(() => {
    if (cdnSeries) return;
    const ctrl = new AbortController();
    const start = initial
      ? comparisonStart
      : [comparisonStart, range.start].sort()[0];
    const end = initial ? shiftDate(range.start, -1) : range.end;
    if (start <= end)
      history(api, names, { start, end }, ctrl.signal)
        .then(setMore)
        .catch(() => {
          if (!ctrl.signal.aborted) setFailed(true);
        });
    else setMore([]);
    return () => ctrl.abort();
  }, [
    api,
    names,
    initial,
    range.start,
    range.end,
    comparisonStart,
    attempt,
    cdnSeries,
  ]);
  const all = useMemo(
    () => cdnSeries ?? [...(more ?? []), ...(initial ?? [])],
    [initial, more, cdnSeries],
  );
  const change = useMemo(() => change28(all, range.end), [all, range.end]);
  const rows = useMemo(() => buckets(all, period, range), [all, range, period]);
  const precedingDay = shiftDate(range.start, -1);
  const previous =
    period === "last-year"
      ? undefined
      : all.find((p) => p.day === precedingDay)?.downloads;
  const direction =
    (change?.difference ?? 0) > 0
      ? "gain"
      : (change?.difference ?? 0) < 0
        ? "loss"
        : "flat";
  const arrow =
    direction === "gain" ? "↑ +" : direction === "loss" ? "↓ −" : "";
  return (
    <div data-market="" className="market">
      <div className="market-head">
        <div>
          <span className="market-symbol">
            {cdnSeries ? "jsDelivr" : "npm"} / {name}
          </span>
          <h3>
            {initial
              ? cdnSeries
                ? "CDN hit movement"
                : "Download movement"
              : "Top " + names.length + " packages combined"}
          </h3>
        </div>
        <div className="market-change">
          <strong className={direction}>
            {change
              ? arrow +
                (change.percent === null
                  ? change.difference.toLocaleString("en-US") + " from zero"
                  : Math.abs(change.percent).toFixed(1) + "%")
              : "—"}
          </strong>
          <small title={comparisonStart + " through " + range.end}>
            28 days vs previous 28
          </small>
          <small className="history-note">
            {(more || cdnSeries) && !change ? "Incomplete history" : ""}
          </small>
        </div>
      </div>
      <div
        className={!initial ? "market-stage" : undefined}
        data-period={period}
      >
        {failed && (
          <p>
            Comparison history unavailable.{" "}
            <button
              onClick={() => {
                setFailed(false);
                setAttempt(attempt + 1);
              }}
            >
              Retry history
            </button>
          </p>
        )}
        {initial || more ? (
          <StockPlot
            rows={rows}
            period={period}
            name={name}
            previous={previous}
            unit={cdnSeries ? "CDN hits" : "downloads"}
            aggregate={!initial}
          />
        ) : (
          !failed && <p className="muted">Loading download history…</p>
        )}
      </div>
      <small className="plot-note">
        Bodies show changes in {cdnSeries ? "CDN hits" : "downloads"}. Wicks are
        decorative.
      </small>
    </div>
  );
}
