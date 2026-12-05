import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  AdjustmentsHorizontalIcon,
  ArrowPathIcon,
  ArrowsRightLeftIcon,
  ChevronRightIcon,
  LinkIcon,
  XMarkIcon,
  TagIcon,
} from "@heroicons/react/20/solid";
import Dependencies from "./Dependencies";
import {
  releaseGraph,
  prerelease,
  timelineLimit,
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
}: {
  name: string;
  period: Period;
  initial: ReleaseGraph;
  count: number;
  unavailable: boolean;
  initialPre: boolean;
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
  const diff = useRef<HTMLDialogElement>(null);
  const memo = useRef(new Map<string, ReleaseGraph>());
  const api = "/api/releases?" + new URLSearchParams({ name });
  useEffect(() => {
    if (catalog || count <= 1) return;
    const ctrl = new AbortController();
    fetch(api, { signal: ctrl.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((data) => {
        if (!ctrl.signal.aborted) setCatalog(data);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setIssue("Release history unavailable");
      });
    return () => ctrl.abort();
  }, [api, catalog, count, attempt]);
  const candidates = useMemo(
    () => catalog?.releases.filter((r) => pre || !prerelease(r.version)) ?? [],
    [catalog, pre],
  );
  const releases = useMemo(() => {
    const window = candidates.slice(-timelineLimit);
    if (
      !catalog ||
      unavailable ||
      pre !== startingPre ||
      (!pre && prerelease(initial.version)) ||
      window.some((r) => r.version === initial.version)
    )
      return window;
    // A pinned historical URL keeps its original graph and up to 29 recent stops.
    return [
      { version: initial.version, date: initial.date, snapshot: -1 },
      ...window.slice(-(timelineLimit - 1)),
    ];
  }, [candidates, catalog, initial, pre, startingPre, unavailable]);
  const indices = useMemo(
    () => new Map(releases.map((r, i) => [r.version, i])),
    [releases],
  );
  const index = indices.get(version) ?? -1;
  const options = useMemo(
    () => releases.map((r) => <option key={r.version}>{r.version}</option>),
    [releases],
  );
  const hasPre = useMemo(
    () => catalog?.releases.some((r) => prerelease(r.version)),
    [catalog],
  );
  useEffect(() => {
    if (!catalog || index < 0) return;
    const selected = releases[index],
      position = candidates.indexOf(selected),
      previous = candidates[position - 1],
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
      (position < 0 ||
        (initial.previous === previous?.version &&
          (initial.diff || !previous)));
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
            if (!r.ok) throw Error();
            next = await r.json();
          }
          if (ctrl.signal.aborted) return;
          memo.current.set(key, next);
          if (memo.current.size > timelineLimit * 2)
            memo.current.delete(memo.current.keys().next().value!);
          setGraph(next);
        } catch {
          if (!ctrl.signal.aborted) setIssue("Version unavailable");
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
    candidates,
    releases,
    pre,
    version,
    attempt,
    dragging,
    initial,
    startingPre,
    unavailable,
  ]);
  const selected = releases[index];
  const date =
    selected?.date ?? (graph.version === version ? graph.date : undefined);
  const total = graph.diff?.total ?? 0;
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
    detailUrl("package", name, period) +
    "&depVersion=" +
    encodeURIComponent(version) +
    (pre ? "&pre=1" : "") +
    "#dependencies";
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
            <span
              className="release-title"
              title={"Latest " + timelineLimit + " releases per view"}
            >
              <TagIcon /> Release
            </span>
            <select
              className="version-picker"
              aria-label="Release"
              value={version}
              disabled={!catalog}
              onChange={(e) => setVersion(e.target.value)}
            >
              {!selected && <option value={version}>{version}</option>}
              {options}
            </select>
            <time className="release-date" dateTime={date}>
              {date?.slice(0, 10)}
            </time>
            {hasPre && (
              <button
                className="mini-action"
                title="Include prereleases"
                aria-label="Include prereleases"
                aria-pressed={pre}
                onClick={() => {
                  const next = catalog?.releases
                    .filter((r) => !pre || !prerelease(r.version))
                    .slice(-timelineLimit);
                  if (!next?.length) return;
                  if (!next.some((r) => r.version === version))
                    setVersion(next[next.length - 1].version);
                  setPre(!pre);
                }}
              >
                <AdjustmentsHorizontalIcon />
              </button>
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
              ) : total ? (
                <button
                  className="diff-action"
                  aria-haspopup="dialog"
                  onClick={() => diff.current?.showModal()}
                >
                  <ArrowsRightLeftIcon />
                  {total} {total === 1 ? "change" : "changes"}
                  <ChevronRightIcon />
                </button>
              ) : graph.previous ? (
                graph.diff ? (
                  "No changes"
                ) : (
                  "Changes unavailable"
                )
              ) : (
                ""
              )}
            </span>
            <span>{releases.at(-1)?.version ?? "…"}</span>
          </div>
          <noscript>
            <form>
              <label>
                Release version <input required name="depVersion" />
              </label>
              <input type="hidden" name="period" value={period} />
              <button>View release</button>
            </form>
          </noscript>
          <dialog
            ref={diff}
            className="dep-dialog changes-dialog"
            aria-labelledby="changes-title"
            onClick={(e) => {
              if (e.target === diff.current) diff.current.close();
            }}
          >
            <div className="dep-dialog-body">
              <div className="summary">
                <div>
                  <h3 id="changes-title">Dependency changes</h3>
                  <small>
                    {graph.previous} → {graph.version}
                  </small>
                </div>
                <button
                  className="mini-action"
                  aria-label="Close changes"
                  onClick={() => diff.current?.close()}
                >
                  <XMarkIcon />
                </button>
              </div>
              {total > 200 && <p>First 200 of {total} changes</p>}
              <ul>
                {graph.diff?.entries.map((d) => (
                  <li key={d.name}>
                    <span className="change-kind">
                      {d.before === undefined
                        ? "Added"
                        : d.after === undefined
                          ? "Removed"
                          : "Updated"}
                    </span>
                    <span>
                      {d.name}
                      <code>
                        {[d.before, d.after].filter(Boolean).join(" → ")}
                      </code>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </dialog>
        </footer>
      )}
    </Dependencies>
  );
}
