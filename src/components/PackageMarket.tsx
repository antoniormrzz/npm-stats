import { useEffect, useState, useRef, useMemo } from "react";
import {
  ArrowDownTrayIcon,
  ArrowsRightLeftIcon,
  CloudIcon,
  ArrowPathIcon,
} from "@heroicons/react/20/solid";
import { detailUrl, periods, type Period } from "../domain/packages";
import {
  buckets,
  packageCsv,
  type normalizeHistory,
} from "../domain/statistics";
import { cdnHistory } from "../domain/cdn";
import { readJson } from "../client/history";
import Market from "./Market";
type Props = {
  name: string;
  period: Period;
  api: string;
  history?: ReturnType<typeof normalizeHistory>;
  cdnFirst: boolean;
};
export default function PackageMarket({
  name,
  period,
  api,
  history,
  cdnFirst,
}: Props) {
  const [cdn, setCdn] = useState(cdnFirst),
    [usage, setUsage] = useState<ReturnType<typeof cdnHistory>>(),
    [failed, fail] = useState(false),
    [attempt, retry] = useState(0);
  const seriesSlot = useRef<HTMLDivElement>(null);
  const loadingHeight = useRef(0);
  const usageExpires = useRef(0);
  const names = useMemo(() => [name], [name]);
  function chooseSource(cdnSelected: boolean) {
    loadingHeight.current = seriesSlot.current?.offsetHeight ?? 0;
    if (cdnSelected && Date.now() >= usageExpires.current) setUsage(undefined);
    setCdn(cdnSelected);
  }
  useEffect(() => {
    if (!cdn || !usage) return;
    function check() {
      if (!document.hidden && Date.now() >= usageExpires.current)
        setUsage(undefined);
    }
    const timer = setTimeout(
      check,
      Math.max(0, usageExpires.current - Date.now()),
    );
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [cdn, usage]);
  useEffect(() => {
    if (!cdn || usage) return;
    const ctrl = new AbortController();
    const path = name
      .split("/")
      .map((s) => encodeURIComponent(s).replace("%40", "@"))
      .join("/");
    readJson(
      "https://data.jsdelivr.com/v1/stats/packages/npm/" +
        path +
        "?period=" +
        (period === "last-year" ? "year" : "quarter"),
      ctrl.signal,
    )
      .then((payload) => {
        if (ctrl.signal.aborted) return;
        const history = cdnHistory(payload, period);
        usageExpires.current =
          Date.now() +
          (period === "last-day" || period === "last-week" ? 1 : 2) * 3_600_000;
        fail(false);
        setUsage(history);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) fail(true);
      });
    return () => ctrl.abort();
  }, [name, period, cdn, usage, attempt]);
  const data = cdn ? usage : history;
  const metric = cdn ? "CDN hits" : "Downloads";
  const csv =
    data && (period === "last-month" || period === "last-year")
      ? packageCsv(
          buckets(data.series, period, data.range),
          period,
          cdn ? "cdn_hits" : "downloads",
        )
      : null;
  return (
    <section className="panel package-market">
      <div className="metric-heading">
        <h2>{metric}</h2>
        <div
          className="source-switch"
          role="group"
          aria-label="Statistics source"
        >
          <button
            aria-label="npm downloads"
            aria-pressed={!cdn}
            onClick={() => chooseSource(false)}
          >
            <i className="npm-mini" aria-hidden="true" />
            npm
          </button>
          <button
            aria-label="jsDelivr CDN hits"
            aria-pressed={cdn}
            onClick={() => chooseSource(true)}
          >
            <CloudIcon />
            jsDelivr
          </button>
        </div>
      </div>
      <strong className="metric">
        {data?.total?.toLocaleString("en-US") ??
          (cdn && !failed && !data ? "…" : "Unavailable")}
      </strong>
      {data?.total === null && (
        <p>Some daily counts are missing for this period.</p>
      )}
      {!cdn && !data && (
        <p>
          Download statistics are temporarily unavailable.{" "}
          <a href={detailUrl("package", name, period)}>Retry counts</a>
        </p>
      )}
      <nav className="periods" aria-label="Download period">
        {Object.entries(periods).map(([key, label]) => (
          <a
            key={key}
            aria-current={key === period ? "page" : undefined}
            href={detailUrl(
              "package",
              name,
              key as Period,
              1,
              cdn ? { source: "jsdelivr" } : undefined,
            )}
          >
            {label}
          </a>
        ))}
      </nav>
      <div
        className="package-series"
        ref={seriesSlot}
        style={
          cdn && !data && loadingHeight.current
            ? { minHeight: loadingHeight.current }
            : undefined
        }
      >
        {data ? (
          <Market
            key={cdn ? "cdn" : "npm"}
            name={name}
            names={names}
            api={api}
            period={period}
            initial={data.series}
            range={data.range}
            cdnSeries={cdn ? usage?.all : undefined}
          />
        ) : (
          cdn && (
            <div className="market source-pending" role="status">
              {failed ? (
                <>
                  <span>CDN history unavailable.</span>{" "}
                  <button
                    className="action-chip"
                    onClick={() => {
                      fail(false);
                      retry((n) => n + 1);
                    }}
                  >
                    <ArrowPathIcon />
                    Retry
                  </button>
                </>
              ) : (
                "Loading CDN history…"
              )}
            </div>
          )
        )}
      </div>
      <div className="metric-actions">
        {csv && data && (
          <a
            className="action-chip"
            href={"data:text/csv;charset=utf-8," + encodeURIComponent(csv)}
            download={
              name.replaceAll("/", "-") +
              "-" +
              (cdn ? "jsdelivr-" : "") +
              period +
              "-" +
              data.range.end +
              ".csv"
            }
            aria-label={cdn ? "Download jsDelivr CSV" : "Download CSV"}
          >
            <ArrowDownTrayIcon />
            CSV
          </a>
        )}
        <a
          className="action-chip"
          href={"/compare?" + new URLSearchParams({ a: name, period })}
          rel="nofollow"
          aria-label="Compare packages"
        >
          <ArrowsRightLeftIcon />
          Compare
        </a>
      </div>
    </section>
  );
}
