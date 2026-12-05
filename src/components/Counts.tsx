import { TableCellsIcon } from "@heroicons/react/20/solid";
import { useEffect, useId, useRef, useState } from "react";
import { countLabel, periods, type Period } from "../domain/packages";
import { isPartialMonth, type Bucket } from "../domain/statistics";

export default function Counts({
  rows,
  period,
  name,
  aggregate,
  unit,
}: {
  rows: Bucket[];
  period: Period;
  name: string;
  aggregate: boolean;
  unit: string;
}) {
  const [ready, setReady] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const position = useRef({ left: 0, top: 0 });
  const heading = useId();
  useEffect(() => setReady(true), []);
  const title = periods[period] + " " + unit + " for " + name;
  const table = (
    <table>
      <caption>
        {rows[0]?.start} through {rows.at(-1)?.end}
      </caption>
      <thead>
        <tr>
          <th scope="col">
            {aggregate ? "From" : period === "last-year" ? "Month" : "Date"}
          </th>
          {aggregate && <th scope="col">Through</th>}
          <th scope="col">{unit === "downloads" ? "Downloads" : unit}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const note =
            period === "last-year" && isPartialMonth(r)
              ? " (partial month)"
              : "";
          return (
            <tr key={r.start}>
              <th scope="row">
                {aggregate ? r.start : countLabel(r.start, period) + note}
              </th>
              {aggregate && (
                <td>
                  {r.end}
                  {note}
                </td>
              )}
              <td>{r.downloads?.toLocaleString("en-US") ?? "Unavailable"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
  if (!ready)
    return (
      <details className="data-table">
        <summary>View counts</summary>
        {table}
      </details>
    );
  return (
    <>
      <button
        type="button"
        className="counts-trigger"
        ref={trigger}
        aria-haspopup="dialog"
        onClick={() => {
          position.current = { left: window.scrollX, top: window.scrollY };
          dialog.current?.showModal();
        }}
      >
        <TableCellsIcon aria-hidden="true" />
        View counts
      </button>
      <dialog
        ref={dialog}
        className="data-table counts-dialog"
        aria-labelledby={heading}
        onClose={() => {
          trigger.current?.focus({ preventScroll: true });
          window.scrollTo({ ...position.current, behavior: "instant" });
        }}
      >
        <header>
          <h2 id={heading}>{title}</h2>
          <button type="button" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </header>
        <div
          className="counts-scroll"
          role="region"
          aria-label={unit === "downloads" ? "Download counts" : "CDN hits"}
          tabIndex={0}
        >
          {table}
        </div>
      </dialog>
    </>
  );
}
