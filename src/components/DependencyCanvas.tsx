import { useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow,
  Background,
  Handle,
  Position,
  useReactFlow,
  useViewport,
  type Node,
  type NodeProps,
  type Edge,
} from "@xyflow/react";
import {
  ArrowsPointingOutIcon,
  ArrowUturnLeftIcon,
  CubeIcon,
  MinusIcon,
  PlusIcon,
} from "@heroicons/react/24/outline";
import {
  dependencyLayout,
  type DependencyBranch,
} from "../domain/dependencies";
import { detailUrl, type Period } from "../domain/packages";
import "@xyflow/react/dist/style.css";

type Props = {
  name: string;
  period: Period;
  branches: DependencyBranch[];
  onOverflow: (branch: DependencyBranch, trigger: HTMLButtonElement) => void;
};
type Leaf = Node<
  {
    name: string;
    kind: string;
    detail?: string;
    href?: string;
    left?: boolean;
    compact: boolean;
    open?: (button: HTMLButtonElement) => void;
  },
  "dependency"
>;
function DependencyNode({ data }: NodeProps<Leaf>) {
  const root = data.kind === "root";
  const slash = data.name.indexOf("/");
  const label =
    slash < 0 ? (
      data.name
    ) : (
      <>
        {data.name.slice(0, slash + 1)}
        <wbr />
        {data.name.slice(slash + 1)}
      </>
    );
  return (
    <div className={"dep-node " + data.kind} title={data.name}>
      {root ? (
        <>
          <Handle
            id="left"
            type="source"
            position={data.compact ? Position.Bottom : Position.Left}
            style={data.compact ? { left: "35%" } : undefined}
          />
          <Handle
            id="right"
            type="source"
            position={data.compact ? Position.Bottom : Position.Right}
            style={data.compact ? { left: "65%" } : undefined}
          />
          <CubeIcon className="dep-cube" aria-hidden="true" />
          <div>
            <small>npm</small>
            <strong>{label}</strong>
          </div>
        </>
      ) : (
        <>
          <Handle
            type="target"
            position={data.left ? Position.Right : Position.Left}
          />
          <div className="dep-label">
            {data.href ? (
              <>
                <a draggable={false} href={data.href}>
                  {label}
                </a>
                <small>{data.detail}</small>
              </>
            ) : (
              <button
                className="nodrag"
                type="button"
                aria-label={data.detail}
                onClick={(e) => data.open?.(e.currentTarget)}
              >
                {data.name} <span aria-hidden="true">↗</span>
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
const nodeTypes = { dependency: DependencyNode };
const fitOptions = { padding: 0.13, maxZoom: 1.15, minZoom: 0.25 };
function Toolbar({ initial }: { initial: Leaf[] }) {
  const { fitView, zoomIn, zoomOut, setNodes } = useReactFlow<Leaf>();
  function reset() {
    setNodes(initial);
    void fitView(fitOptions);
  }
  const { zoom } = useViewport();
  return (
    <div
      className="dep-tools nodrag nopan"
      role="group"
      aria-label="Canvas controls"
    >
      <button
        aria-label="Zoom out"
        title="Zoom out"
        disabled={zoom <= 0.25}
        onClick={() => void zoomOut()}
      >
        <MinusIcon />
      </button>
      <span aria-label="Zoom level">{Math.round(zoom * 100)}%</span>
      <button
        aria-label="Zoom in"
        title="Zoom in"
        disabled={zoom >= 2.5}
        onClick={() => void zoomIn()}
      >
        <PlusIcon />
      </button>
      <button
        aria-label="Fit graph"
        title="Fit graph"
        onClick={() => void fitView(fitOptions)}
      >
        <ArrowsPointingOutIcon />
      </button>
      <button aria-label="Reset layout" title="Reset layout" onClick={reset}>
        <ArrowUturnLeftIcon />
      </button>
    </div>
  );
}
function Diagram({
  name,
  branches,
  period,
  compact,
  onOverflow,
}: Props & { compact: boolean }) {
  const { nodes, edges } = useMemo(() => {
    const size = { width: compact ? 174 : 208, height: 66 };
    const nodes: Leaf[] = [
      {
        id: "root",
        type: "dependency",
        position: { x: 0, y: 0 },
        ...size,
        data: { name, kind: "root", compact },
        ariaLabel: name + " package",
      },
    ];
    const edges: Edge[] = [];
    for (const { branch, dep, index, left, position } of dependencyLayout(
      branches,
      compact,
    )) {
      const id = branch.type + "-" + index,
        more = branch.total - branch.shown + " more";
      nodes.push({
        id,
        type: "dependency",
        position,
        ...size,
        ariaLabel: (dep?.name ?? more) + " · " + branch.label,
        data: {
          kind: branch.type,
          compact,
          left,
          name: dep?.name ?? more,
          href: dep ? detailUrl("package", dep.target, period) : undefined,
          detail: dep
            ? dep.range + (dep.optional ? " · optional" : "")
            : more + " " + branch.label.toLowerCase(),
          open: dep ? undefined : (button) => onOverflow(branch, button),
        },
      });
      edges.push({
        id: "edge-" + id,
        source: "root",
        target: id,
        sourceHandle: left ? "left" : "right",
        className: "dep-edge " + branch.type,
      });
    }
    return { nodes, edges };
  }, [name, branches, period, compact, onOverflow]);
  return (
    <ReactFlow
      aria-label={"Dependencies of " + name}
      defaultNodes={nodes}
      defaultEdges={edges}
      nodeTypes={nodeTypes}
      fitView
      fitViewOptions={fitOptions}
      minZoom={0.25}
      maxZoom={2.5}
      nodesConnectable={false}
      edgesReconnectable={false}
      edgesFocusable={false}
      deleteKeyCode={null}
      colorMode="dark"
      nodeDragThreshold={4}
      zoomOnPinch
      panOnDrag
      zoomOnScroll
    >
      <Background gap={20} size={1.2} color="#344051" />
      <Toolbar initial={nodes} />
    </ReactFlow>
  );
}
export default function DependencyCanvas(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState<boolean>();
  useEffect(() => {
    const el = host.current!;
    const resize = () => setCompact(el.clientWidth < 600);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      <div className="dep-legend">
        {props.branches.map((b) => (
          <span key={b.type} className={b.type}>
            {b.label} <b>{b.total}</b>
          </span>
        ))}
        <small>Drag to move · Scroll or pinch to zoom</small>
      </div>
      <div ref={host} className="dep-canvas">
        {compact !== undefined && (
          <Diagram key={String(compact)} compact={compact} {...props} />
        )}
      </div>
    </>
  );
}
