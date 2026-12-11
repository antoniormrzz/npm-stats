import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowsRightLeftIcon, XMarkIcon } from "@heroicons/react/20/solid";
import {
  releaseDiff,
  releaseVersionError,
  type Catalog,
  type ReleaseGraph,
} from "../domain/releases";

type Pair = { from: string; to: string };

function VersionField({
  label,
  value,
  error,
  change,
}: {
  label: string;
  value: string;
  error?: string;
  change: (value: string) => void;
}) {
  const id = "release-" + label;
  return (
    <div className="version-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name={label}
        value={value}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? id + "-error" : undefined}
        onFocus={(e) => e.target.select()}
        onChange={(e) => change(e.target.value)}
      />
      {error && (
        <small className="field-error" id={id + "-error"}>
          {error}
        </small>
      )}
    </div>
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
  const [invalid, setInvalid] = useState<Partial<Pair>>({});
  const [result, setResult] = useState<{
    key: string;
    diff?: ReleaseGraph["diff"];
    rateLimited?: boolean;
  }>();
  const key = JSON.stringify(pair);
  const versions = useMemo(
    () => new Set(catalog?.releases.map((r) => r.version)),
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
        if (r.status === 429) {
          if (!ctrl.signal.aborted) setResult({ key, rateLimited: true });
          return;
        }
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
            const next = { from: draft.from.trim(), to: draft.to.trim() };
            const errors = {
              from: releaseVersionError(next.from, versions),
              to: releaseVersionError(next.to, versions),
            };
            setInvalid(errors);
            if (errors.from || errors.to) {
              e.currentTarget
                .querySelector<HTMLInputElement>(
                  errors.from ? '[name="From"]' : '[name="To"]',
                )
                ?.focus();
              return;
            }
            setDraft(next);
            setPair(next);
          }}
        >
          <VersionField
            label="From"
            value={draft.from}
            error={invalid.from}
            change={(from) => {
              setDraft({ ...draft, from });
              setInvalid({ ...invalid, from: undefined });
            }}
          />
          <VersionField
            label="To"
            value={draft.to}
            error={invalid.to}
            change={(to) => {
              setDraft({ ...draft, to });
              setInvalid({ ...invalid, to: undefined });
            }}
          />
          <button
            type="button"
            aria-label="Swap releases"
            title="Swap releases"
            onClick={() => {
              const next = { from: pair.to, to: pair.from };
              setInvalid({});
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
          {pair.from +
            " → " +
            pair.to +
            " · " +
            (result?.key !== key
              ? catalogFailed
                ? "Release history unavailable"
                : "Loading releases…"
              : !diff
                ? result?.rateLimited
                  ? "Too many requests — wait a moment and try again."
                  : "Release data unavailable"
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
