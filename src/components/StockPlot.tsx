import Counts from "./Counts";
import { useState } from "react";
import { periods, type Period } from "../domain/packages";
import {
  candles,
  isPartialMonth,
  trendBuckets,
  type Bucket,
} from "../domain/statistics";

const formatAxis = Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});
export default function StockPlot({
  rows: allRows,
  period,
  name,
  aggregate,
  unit = "downloads",
  previous,
  compact = false,
}: {
  rows: Bucket[];
  period: Period;
  name: string;
  aggregate: boolean;
  unit?: string;
  previous?: number;
  compact?: boolean;
}) {
  const rows = trendBuckets(allRows, period);
  const latest = allRows.at(-1);
  const partial =
    !compact && period === "last-year" && latest && isPartialMonth(latest)
      ? latest
      : undefined;
  const [active, setActive] = useState(rows.length - 1);
  const index = Math.min(active, rows.length - 1),
    row = rows[index];
  const canPlot = row && rows.some((r) => r.downloads !== null);
  const bars = candles(rows, name, previous);
  const showCursor = !compact || rows.length > 1;
  const max = Math.max(1, ...bars.map((b) => b?.high ?? 0));
  const valid = bars.filter((b): b is NonNullable<typeof b> => b !== null);
  const min = valid.length
    ? Math.max(0, Math.min(...valid.map((b) => b.low)) - max * 0.035)
    : 0;
  const width = 600,
    step = width / Math.max(1, rows.length);
  const x = (i: number) => (i + 0.5) * step;
  const y = (n: number) => 140 - ((n - min) / (max - min)) * 123;
  const describe = (r: Bucket) =>
    r.start +
    (r.end === r.start ? "" : " – " + r.end) +
    " · " +
    (r.downloads === null
      ? "Unavailable"
      : r.downloads.toLocaleString("en-US") + " " + unit);
  return (
    <figure className={compact ? "card-stock-plot" : "stock-plot"}>
      {canPlot ? (
        <>
          <div className="plot-frame">
            {!compact && (
              <div className="plot-scale" aria-hidden="true">
                <span>{formatAxis.format(max)}</span>
                <span>{formatAxis.format((max + min) / 2)}</span>
                <span>{formatAxis.format(min)}</span>
              </div>
            )}
            <svg
              viewBox="0 0 600 155"
              preserveAspectRatio="none"
              aria-label={
                (compact
                  ? periods[period] + " download history"
                  : unit === "downloads"
                    ? "Download changes"
                    : "CDN hit changes") +
                " for " +
                name
              }
              role="img"
              onPointerMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setActive(
                  Math.max(
                    0,
                    Math.min(
                      rows.length - 1,
                      Math.floor(
                        ((e.clientX - rect.left) / rect.width) * rows.length,
                      ),
                    ),
                  ),
                );
              }}
            >
              {[17, 78.5, 140].map((level) => (
                <line
                  key={level}
                  x1="0"
                  x2={width}
                  y1={level}
                  y2={level}
                  className="grid-line"
                />
              ))}
              {showCursor && (
                <line
                  x1={x(index)}
                  x2={x(index)}
                  y1={4}
                  y2={148}
                  className="crosshair"
                />
              )}
              {bars.map(
                (bar, i) =>
                  bar && (
                    <g
                      key={rows[i].start}
                      className={
                        bar.close > bar.open
                          ? "gain"
                          : bar.close < bar.open
                            ? "loss"
                            : "flat"
                      }
                    >
                      <title>{describe(rows[i])}</title>
                      <line
                        x1={x(i)}
                        x2={x(i)}
                        y1={y(bar.high)}
                        y2={y(bar.low)}
                        stroke="currentColor"
                      />
                      {!showCursor ? (
                        <circle
                          cx={x(i)}
                          cy={y(bar.close)}
                          r="5"
                          fill="currentColor"
                        />
                      ) : (
                        <rect
                          x={x(i) - Math.min(17, step * 0.58) / 2}
                          y={Math.min(y(bar.open), y(bar.close))}
                          width={Math.min(17, step * 0.58)}
                          height={Math.max(
                            2,
                            Math.abs(y(bar.close) - y(bar.open)),
                          )}
                          rx="1.3"
                          fill="currentColor"
                        />
                      )}
                    </g>
                  ),
              )}
            </svg>
          </div>
          {!compact && (
            <div className="plot-dates">
              <span>{rows[0].start}</span>
              <span>{rows.at(-1)!.end}</span>
            </div>
          )}
          <div className="plot-cursor">
            <span>{describe(row)}</span>
            {showCursor && (
              <input
                type="range"
                min={0}
                max={rows.length - 1}
                value={index}
                onChange={(e) => setActive(Number(e.target.value))}
                aria-label={
                  unit === "downloads"
                    ? "Inspect download count"
                    : "Inspect CDN hits"
                }
                aria-valuetext={describe(row)}
              />
            )}
          </div>
        </>
      ) : (
        <p className="muted">
          {period === "last-year"
            ? "No complete monthly counts in this range."
            : unit === "downloads"
              ? "Download history unavailable for this range."
              : "CDN hit history unavailable for this range."}
        </p>
      )}
      {partial && (
        <p className="partial-month">
          <strong>
            {partial.start.endsWith("-01") ? "Month to date" : "Partial month"}
          </strong>{" "}
          {describe(partial)}
        </p>
      )}
      {!compact && (
        <Counts
          rows={allRows}
          period={period}
          name={name}
          unit={unit}
          aggregate={aggregate}
        />
      )}
    </figure>
  );
}
