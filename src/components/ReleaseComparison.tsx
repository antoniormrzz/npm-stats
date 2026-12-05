import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowsRightLeftIcon, XMarkIcon } from "@heroicons/react/20/solid";
import {
  releaseDiff,
  type Catalog,
  type ReleaseGraph,
} from "../domain/releases";

type Pair = { from: string; to: string };

function VersionField({
  label,
  value,
  versions,
  change,
}: {
  label: string;
  value: string;
  versions: string[];
  change: (v: string) => void;
}) {
  const id = "versions-" + label;
  const [filter, setFilter] = useState("");
  const matches = versions.filter((v) => v.includes(filter)).slice(0, 12);
  return (
    <label>
      {label}
      <input
        list={id}
        value={value}
        required
        autoComplete="off"
        spellCheck={false}
        onFocus={(e) => {
          e.target.select();
          setFilter("");
        }}
        onChange={(e) => {
          change(e.target.value);
          setFilter(e.target.value);
        }}
      />
      <datalist id={id}>
        {matches.map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
    </label>
  );
}

export default function ReleaseComparison({
  catalog,
  pair,
  setPair,
  initial,
  api,
  onClose,
  catalogFailed,
}: {
  catalog?: Catalog;
  catalogFailed: boolean;
  pair: Pair;
  setPair: (pair: Pair) => void;
  initial: ReleaseGraph;
  api: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const original = useRef("");
  const [draft, setDraft] = useState(pair);
  const [invalid, setInvalid] = useState("");
  const [result, setResult] = useState<{
    key: string;
    diff?: ReleaseGraph["diff"];
  }>();
  const key = JSON.stringify(pair);
  const versions = useMemo(
    () => (catalog?.releases ?? []).map((r) => r.version).reverse(),
    [catalog],
  );
  useEffect(() => {
    const url = new URL(location.href);
    url.searchParams.delete("depFrom");
    original.current = url.href;
    dialog.current?.showModal();
    return () => history.replaceState(history.state, "", original.current);
  }, []);
  useEffect(() => {
    const url = new URL(location.href);
    url.searchParams.set("depFrom", pair.from);
    url.searchParams.set("depVersion", pair.to);
    url.hash = "dependencies";
    history.replaceState(history.state, "", url);
    if (
      initial.previous === pair.from &&
      initial.version === pair.to &&
      initial.diff
    ) {
      setResult({ key, diff: initial.diff });
      return;
    }
    if (!catalog) return;
    const from = catalog.releases.find((r) => r.version === pair.from);
    const to = catalog.releases.find((r) => r.version === pair.to);
    if (!from || !to) {
      setResult({ key });
      return;
    }
    if (catalog.snapshots) {
      const snapshots = catalog.snapshots;
      setResult({
        key,
        diff: releaseDiff(snapshots[from.snapshot], snapshots[to.snapshot]),
      });
      return;
    }
    const ctrl = new AbortController();
    fetch(
      api + "&" + new URLSearchParams({ from: pair.from, version: pair.to }),
      { signal: ctrl.signal },
    )
      .then(async (r) => {
        if (!r.ok) throw Error();
        const diff: ReleaseGraph["diff"] = await r.json();
        if (!ctrl.signal.aborted) setResult({ key, diff });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setResult({ key });
      });
    return () => ctrl.abort();
  }, [api, catalog, key, pair, initial]);
  const diff = result?.key === key ? result.diff : undefined;
  return (
    <dialog
      className="dep-dialog changes-dialog"
      ref={dialog}
      onClose={onClose}
      aria-labelledby="changes-title"
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current.close();
      }}
    >
      <div className="dep-dialog-body">
        <div className="summary">
          <h3 id="changes-title">Compare releases</h3>
          <button
            className="mini-action"
            aria-label="Close changes"
            onClick={() => dialog.current?.close()}
          >
            <XMarkIcon />
          </button>
        </div>
        <form
          className="release-pair"
          onSubmit={(e) => {
            e.preventDefault();
            if (
              !versions.includes(draft.from) ||
              !versions.includes(draft.to)
            ) {
              setInvalid("Choose a published version for each release.");
              return;
            }
            setInvalid("");
            setPair({ ...draft });
          }}
        >
          <VersionField
            label="From"
            value={draft.from}
            versions={versions}
            change={(from) => setDraft({ ...draft, from })}
          />
          <VersionField
            label="To"
            value={draft.to}
            versions={versions}
            change={(to) => setDraft({ ...draft, to })}
          />
          <button
            type="button"
            aria-label="Swap releases"
            title="Swap releases"
            onClick={() => {
              const next = { from: pair.to, to: pair.from };
              setInvalid("");
              setDraft(next);
              setPair(next);
            }}
          >
            <ArrowsRightLeftIcon />
          </button>
          <button className="pair-submit" disabled={!catalog}>
            Compare
          </button>
        </form>
        <p className="pair-status" role="status">
          {invalid ||
            pair.from +
              " → " +
              pair.to +
              " · " +
              (result?.key !== key
                ? catalogFailed
                  ? "Release history unavailable"
                  : "Loading releases…"
                : !diff
                  ? "Release data unavailable"
                  : !diff.total
                    ? "Identical requirements"
                    : diff.total + (diff.total === 1 ? " change" : " changes"))}
        </p>
        <div className="diff-list">
          {diff && diff.total > 200 && <p>First 200 of {diff.total} changes</p>}
          <ul>
            {diff?.entries.map((d) => (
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
                  <code>{[d.before, d.after].filter(Boolean).join(" → ")}</code>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </dialog>
  );
}
