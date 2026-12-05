import { useCallback, useEffect, useRef, useState } from "react";
import { ShareIcon, ListBulletIcon } from "@heroicons/react/20/solid";
import type Canvas from "./DependencyCanvas";
import type { DependencyBranch } from "../domain/dependencies";
import { detailUrl, type Period } from "../domain/packages";
import "../styles/dependencies.css";

type Props = {
  children?: React.ReactNode;
  emptyLabel: string;
  name: string;
  period: Period;
  branches: DependencyBranch[];
};
function OverflowLinks({
  branch,
  period,
}: {
  branch: DependencyBranch;
  period: Period;
}) {
  return (
    <div className="overflow-links">
      <p>
        {branch.nodes.slice(branch.shown).map((n) => (
          <a
            key={n.name}
            href={detailUrl("package", n.target, period)}
            title={n.range + (n.optional ? " · optional" : "")}
            aria-label={
              n.name + " " + n.range + (n.optional ? " optional" : "")
            }
          >
            {n.name}
          </a>
        ))}
      </p>
      {branch.total > branch.nodes.length && (
        <p>
          {branch.total - branch.nodes.length} additional dependencies beyond
          the display limit.
        </p>
      )}
    </div>
  );
}
export default function Dependencies({
  name,
  period,
  branches,
  children,
  emptyLabel,
}: Props) {
  const [view, setView] = useState<"graph" | "list">("list");
  const [ready, setReady] = useState(false);
  const [Graph, setGraph] = useState<typeof Canvas>();
  const [failed, setFailed] = useState(false);
  const [overflow, setOverflow] = useState<DependencyBranch>();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>();
  const openOverflow = useCallback(
    (branch: DependencyBranch, button: HTMLButtonElement) => {
      opener.current = button;
      setOverflow(branch);
    },
    [],
  );
  useEffect(() => {
    let preferred: "graph" | "list" = "graph";
    try {
      if (localStorage.getItem("dependencies-layout") === "list")
        preferred = "list";
    } catch {}
    setView(preferred);
    setReady(true);
  }, []);
  useEffect(() => {
    if (view === "graph" && !Graph) {
      let mounted = true;
      import("./DependencyCanvas")
        .then((module) => {
          if (mounted) setGraph(() => module.default);
        })
        .catch(() => {
          if (mounted) {
            setFailed(true);
            setView("list");
          }
        });
      return () => {
        mounted = false;
      };
    }
  }, [view, Graph]);
  useEffect(() => {
    if (overflow) dialog.current?.showModal();
  }, [overflow]);
  const graphVisible = view === "graph" && !!Graph;
  function choose(value: "graph" | "list") {
    setFailed(false);
    setView(value);
    try {
      localStorage.setItem("dependencies-layout", value);
    } catch {}
  }
  return (
    <section
      id="dependencies"
      className="panel dependency-view"
      data-layout={graphVisible ? "graph" : "list"}
      aria-labelledby="dependencies-title"
    >
      <div className="summary">
        <h2 id="dependencies-title">Dependencies</h2>
        {ready && (
          <div
            className="view-controls"
            role="group"
            aria-label="Dependency layout"
          >
            <button
              aria-pressed={view === "graph"}
              onClick={() => choose("graph")}
            >
              <ShareIcon aria-hidden="true" />
              Graph
            </button>
            <button
              aria-pressed={view === "list"}
              onClick={() => choose("list")}
            >
              <ListBulletIcon aria-hidden="true" />
              List
            </button>
          </div>
        )}
      </div>
      {failed && <p>Canvas unavailable. Choose Graph to retry.</p>}
      <div className="dependency-stage">
        {graphVisible ? (
          <Graph
            emptyLabel={emptyLabel}
            name={name}
            period={period}
            branches={branches}
            onOverflow={openOverflow}
          />
        ) : (
          <div className="dependency-list">
            {!branches.length && <p>{emptyLabel}</p>}
            {branches.map((branch) => (
              <section
                key={branch.type}
                className={branch.type}
                aria-label={branch.label}
              >
                <h3>
                  {branch.label} <small>{branch.total}</small>
                </h3>
                <ul>
                  {branch.nodes.slice(0, branch.shown).map((n) => (
                    <li key={n.name}>
                      <a href={detailUrl("package", n.target, period)}>
                        {n.name}
                      </a>{" "}
                      <small>
                        {n.range}
                        {n.optional && " · optional"}
                      </small>
                    </li>
                  ))}
                </ul>
                {branch.total > branch.shown && (
                  <details
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.currentTarget.open = false;
                        e.currentTarget.querySelector("summary")?.focus();
                      }
                    }}
                  >
                    <summary>
                      {branch.total - branch.shown} more{" "}
                      {branch.label.toLowerCase()}
                    </summary>
                    <OverflowLinks branch={branch} period={period} />
                  </details>
                )}
              </section>
            ))}
          </div>
        )}
      </div>
      {children}
      <dialog
        ref={dialog}
        className="dep-dialog"
        aria-labelledby="dep-dialog-title"
        onClose={() => {
          setOverflow(undefined);
          opener.current?.focus({ preventScroll: true });
        }}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        {overflow && (
          <div className="dep-dialog-body">
            <div className="summary">
              <h3 id="dep-dialog-title">More {overflow.label.toLowerCase()}</h3>
              <button
                aria-label="Close dependency list"
                onClick={() => dialog.current?.close()}
              >
                ×
              </button>
            </div>
            <OverflowLinks branch={overflow} period={period} />
          </div>
        )}
      </dialog>
    </section>
  );
}
