import { useState } from "react";
import { candles, type Bucket } from "../domain/statistics";

const compact = Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});
export default function StockPlot({
  rows,
  name,
  showLine,
  previous,
}: {
  rows: Bucket[];
  name: string;
  showLine: boolean;
  previous?: number;
}) {
  const [active, setActive] = useState(rows.length - 1);
  const index = Math.min(active, rows.length - 1),
    row = rows[index];
  if (!row || rows.every((r) => r.downloads === null))
    return <p>Download history unavailable for this range.</p>;
  const bars = candles(rows, name, previous);
  const max = Math.max(1, ...bars.map((b) => b?.high ?? 0));
  const valid = bars.filter((b): b is NonNullable<typeof b> => b !== null);
  const min = Math.max(0, Math.min(...valid.map((b) => b.low)) - max * 0.035);
  const width = 600,
    step = width / rows.length;
  const x = (i: number) => (i + 0.5) * step;
  const y = (n: number) => 140 - ((n - min) / (max - min)) * 123;
  const describe = (r: Bucket) =>
    r.start +
    (r.end === r.start ? "" : " – " + r.end) +
    " · " +
    (r.downloads === null
      ? "Unavailable"
      : r.downloads.toLocaleString("en-US") + " downloads");
  const line = bars
    .map((b, i) =>
      b ? (i && bars[i - 1] ? "L" : "M") + x(i) + " " + y(b.close) : "",
    )
    .join(" ");
  return (
    <figure className="stock-plot">
      <div className="plot-frame">
        <div className="plot-scale" aria-hidden="true">
          <span>{compact.format(max)}</span>
          <span>{compact.format((max + min) / 2)}</span>
          <span>{compact.format(min)}</span>
        </div>
        <svg
          viewBox="0 0 600 155"
          preserveAspectRatio="none"
          aria-label={"Download changes for " + name}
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
          <line
            x1={x(index)}
            x2={x(index)}
            y1={4}
            y2={148}
            className="crosshair"
          />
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
                  <rect
                    x={x(i) - Math.min(17, step * 0.58) / 2}
                    y={Math.min(y(bar.open), y(bar.close))}
                    width={Math.min(17, step * 0.58)}
                    height={Math.max(2, Math.abs(y(bar.close) - y(bar.open)))}
                    rx="1.3"
                    fill="currentColor"
                  />
                </g>
              ),
          )}
        </svg>
      </div>
      <div className="plot-dates">
        <span>{rows[0].start}</span>
        <span>{rows.at(-1)!.end}</span>
      </div>
      <label className="plot-cursor">
        <span>{describe(row)}</span>
        <input
          type="range"
          min={0}
          max={rows.length - 1}
          value={index}
          onChange={(e) => setActive(Number(e.target.value))}
          aria-label="Inspect download count"
          aria-valuetext={describe(row)}
        />
      </label>
      {showLine && (
        <details className="data-table">
          <summary>Compare line chart and counts</summary>
          <svg
            className="aggregate-line"
            viewBox="0 0 600 155"
            preserveAspectRatio="none"
            role="img"
            aria-label="Combined package download history"
          >
            <path d={line} fill="none" stroke="currentColor" strokeWidth="2" />
          </svg>
          <table>
            <thead>
              <tr>
                <th>From</th>
                <th>Through</th>
                <th>Downloads</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.start}>
                  <td>{r.start}</td>
                  <td>{r.end}</td>
                  <td>
                    {r.downloads?.toLocaleString("en-US") ?? "Unavailable"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </figure>
  );
}
