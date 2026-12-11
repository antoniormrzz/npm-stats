import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  ArrowPathIcon,
  ArrowsRightLeftIcon,
  LinkIcon,
  TagIcon,
} from "@heroicons/react/20/solid";
import ReleaseComparison from "./ReleaseComparison";
import Dependencies from "./Dependencies";
import {
  releaseGraph,
  prerelease,
  type ReleaseGraph,
  type Catalog,
} from "../domain/releases";
import { detailUrl, type Period } from "../domain/packages";

export default function ReleaseExplorer({
  name,
  period,
  initial,
  count,
  unavailable,
  initialPre,
  initialFrom,
}: {
  name: string;
  period: Period;
  initial: ReleaseGraph;
  count: number;
  unavailable: boolean;
  initialPre: boolean;
  initialFrom?: string;
}) {
  const [catalog, setCatalog] = useState<Catalog>(),
    [attempt, retry] = useState(0);
  const startingPre = initialPre || prerelease(initial.version);
  const [version, setVersion] = useState(initial.version),
    [pre, setPre] = useState(startingPre);
  const [graph, setGraph] = useState(initial),
    [issue, setIssue] = useState(""),
    [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [pair, setPair] = useState<{ from: string; to: string } | null>(
    initialFrom ? { from: initialFrom, to: initial.version } : null,
  );
  const comparisonOpen = !!pair;
  const memo = useRef(new Map<string, ReleaseGraph>());
  const api = "/api/releases?" + new URLSearchParams({ name });
  useEffect(() => {
    if (catalog || count <= 1) return;
    const ctrl = new AbortController();
    fetch(api, { signal: ctrl.signal })
      .then((r) => {
        if (r.status === 429) throw Error("rate-limited");
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((data) => {
        if (!ctrl.signal.aborted) setCatalog(data);
      })
      .catch((error) => {
        if (!ctrl.signal.aborted)
          setIssue(
            error instanceof Error && error.message === "rate-limited"
              ? "Too many requests — wait a moment and retry."
              : "Release history unavailable",
          );
      });
    return () => ctrl.abort();
  }, [api, catalog, count, attempt]);
  const releases = useMemo(
    () => catalog?.releases.filter((r) => pre || !prerelease(r.version)) ?? [],
    [catalog, pre],
  );
  const indices = useMemo(
    () => new Map(releases.map((r, i) => [r.version, i])),
    [releases],
  );
  const index = indices.get(version) ?? -1;
  const hasPre = useMemo(
    () => catalog?.releases.some((r) => prerelease(r.version)),
    [catalog],
  );
  useEffect(() => {
    if (!catalog || index < 0 || comparisonOpen) return;
    const selected = releases[index],
      previous = releases[index - 1],
      snapshots = catalog.snapshots;
    const local = snapshots && selected.snapshot >= 0;
    if (dragging && !local) return;
    const key = selected.version + "/" + (previous?.version ?? pre);
    const ctrl = new AbortController();
    setIssue("");
    const useInitial =
      !unavailable &&
      selected.version === initial.version &&
      pre === startingPre &&
      initial.previous === previous?.version &&
      (initial.diff || !previous);
    const hit = memo.current.get(key) ?? (useInitial ? initial : undefined);
    setBusy(!local && !hit);
    // Local scrubbing coalesces rapid pointer events. Remote scrubbing waits for a pause.
    const timer = setTimeout(
      async () => {
        try {
          if (hit) {
            setGraph(hit);
            return;
          }
          let next: ReleaseGraph;
          if (local)
            next = releaseGraph(
              selected,
              snapshots[selected.snapshot],
              previous,
              previous && snapshots[previous.snapshot],
            );
          else {
            const r = await fetch(
              api +
                "&" +
                new URLSearchParams({ version, pre: pre ? "1" : "0" }),
              { signal: ctrl.signal },
            );
            if (r.status === 429) throw Error("rate-limited");
            if (!r.ok) throw Error();
            next = await r.json();
          }
          if (ctrl.signal.aborted) return;
          memo.current.set(key, next);
          if (memo.current.size > 60)
            memo.current.delete(memo.current.keys().next().value!);
          setGraph(next);
        } catch (error) {
          if (!ctrl.signal.aborted)
            setIssue(
              error instanceof Error && error.message === "rate-limited"
                ? "Too many requests — wait a moment and retry."
                : "Version unavailable",
            );
        } finally {
          if (!ctrl.signal.aborted) setBusy(false);
        }
      },
      local || hit ? 100 : 250,
    );
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [
    api,
    catalog,
    index,
    releases,
    pre,
    version,
    attempt,
    dragging,
    comparisonOpen,
    initial,
    startingPre,
    unavailable,
  ]);
  const selected = releases[index];
  const date =
    selected?.date ?? (graph.version === version ? graph.date : undefined);
  const total = graph.diff?.total ?? 0;
  const baseline =
    releases[index - 1] ?? catalog?.releases.find((r) => r.version !== version);
  if (count <= 1 && !graph.branches.length)
    return (
      <section id="dependencies" aria-label="Dependencies">
        <p className="muted">
          {unavailable
            ? "Release unavailable"
            : "No direct dependencies declared."}
        </p>
      </section>
    );
  const link =
    detailUrl("package", name, period, 1, {
      depVersion: version,
      pre: pre ? "1" : undefined,
    }) + "#dependencies";
  return (
    <Dependencies
      name={name}
      period={period}
      branches={graph.branches}
      emptyLabel={
        issue || (unavailable && graph === initial)
          ? "Release unavailable"
          : "No direct dependencies"
      }
    >
      {count > 1 && (
        <footer className="release-strip">
          <div className="release-row">
            <span className="release-version" title={version}>
              <TagIcon aria-hidden="true" />
              <code>{version}</code>
            </span>
            <time className="release-date" dateTime={date}>
              {date?.slice(0, 10)}
            </time>
            {hasPre &&
              catalog?.releases.some((r) => !prerelease(r.version)) && (
                <label
                  className="release-filter"
                  title="Include prerelease versions in the timeline"
                >
                  <input
                    type="checkbox"
                    aria-label="Include prereleases"
                    checked={pre}
                    onChange={(e) => {
                      const include = e.target.checked;
                      if (!include && prerelease(version)) {
                        const recent = releases
                          .slice(0, index)
                          .findLast((r) => !prerelease(r.version));
                        const fallback =
                          recent ??
                          releases.find((r) => !prerelease(r.version));
                        if (fallback) setVersion(fallback.version);
                      }
                      setPre(include);
                    }}
                  />
                  Prereleases
                </label>
              )}
            <a
              className="mini-action"
              href={link}
              title="Link to this release"
              aria-label="Permalink"
            >
              <LinkIcon />
            </a>
          </div>
          <input
            className="release-slider"
            style={
              {
                "--progress":
                  (100 * Math.max(0, index)) /
                    Math.max(1, releases.length - 1) +
                  "%",
              } as CSSProperties
            }
            aria-label="Release timeline"
            aria-valuetext={version}
            type="range"
            min={0}
            max={Math.max(0, releases.length - 1)}
            value={Math.max(0, index)}
            disabled={releases.length < 2}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging(true);
            }}
            onLostPointerCapture={() => setDragging(false)}
            onPointerUp={() => setDragging(false)}
            onPointerCancel={() => setDragging(false)}
            onChange={(e) =>
              setVersion(releases[Number(e.target.value)].version)
            }
          />
          <div className="release-meta">
            <span>{releases[0]?.version ?? "…"}</span>
            <span role="status">
              {issue ? (
                <button
                  className="diff-action"
                  onClick={() => {
                    setIssue("");
                    retry((v) => v + 1);
                  }}
                >
                  <ArrowPathIcon />
                  {issue} · Retry
                </button>
              ) : busy || (selected && graph.version !== version) ? (
                "Updating graph…"
              ) : (
                <button
                  className="diff-action"
                  aria-haspopup="dialog"
                  disabled={!baseline}
                  onClick={() =>
                    baseline && setPair({ from: baseline.version, to: version })
                  }
                >
                  <ArrowsRightLeftIcon /> Compare releases
                  {total > 0 && <span aria-hidden="true"> · {total}</span>}
                </button>
              )}
            </span>
            <span>{releases.at(-1)?.version ?? "…"}</span>
          </div>
          <noscript>
            <form action="#dependencies">
              <label>
                Compare from (optional){" "}
                <input name="depFrom" defaultValue={initialFrom} />
              </label>
              <label>
                Release version{" "}
                <input
                  required
                  name="depVersion"
                  defaultValue={initial.version}
                />
              </label>
              <input type="hidden" name="period" value={period} />
              <button>View release</button>
            </form>
            {initialFrom &&
              (initial.diff ? (
                <section>
                  <h3>
                    {initialFrom} → {initial.version}
                  </h3>
                  <p>
                    {initial.diff.total
                      ? initial.diff.total + " changes"
                      : "Identical requirements"}
                  </p>
                  <ul>
                    {initial.diff.entries.map((d) => (
                      <li key={d.name}>
                        {d.name} · {d.before ?? "Added"} →{" "}
                        {d.after ?? "Removed"}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : (
                <p>Release data unavailable</p>
              ))}
          </noscript>
          {pair && (
            <ReleaseComparison
              catalogFailed={!catalog && !!issue}
              catalog={catalog}
              pair={pair}
              setPair={setPair}
              initial={graph}
              api={api}
              onClose={() => setPair(null)}
            />
          )}
        </footer>
      )}
    </Dependencies>
  );
}
