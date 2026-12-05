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
} from "@heroicons/react/20/solid";
import {
  dependencyLayout,
  type ColumnLayout,
  type DependencyBranch,
} from "../domain/dependencies";
import { detailUrl, type Period } from "../domain/packages";
import "@xyflow/react/dist/style.css";

type Props = {
  name: string;
  emptyLabel: string;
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
const minZoom = 0.15;
const fitOptions = {
  padding: { x: "12px", top: "12px", bottom: "64px" },
  maxZoom: 1.15,
  minZoom,
} as const;
function Toolbar({ initial, edges }: { initial: Leaf[]; edges: Edge[] }) {
  const { fitView, zoomIn, zoomOut, setNodes, setEdges } = useReactFlow<Leaf>();
  useEffect(() => {
    setNodes(initial);
    setEdges(edges);
  }, [initial, edges, setNodes, setEdges]);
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
        disabled={zoom <= minZoom}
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
  layout,
  onOverflow,
}: Props & { layout: ColumnLayout }) {
  const compact = layout === "mobile";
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
      layout,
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
        ...(layout === "four" && {
          type: "smoothstep",
          pathOptions: { stepPosition: 0.04 },
        }),
        id: "edge-" + id,
        source: "root",
        target: id,
        sourceHandle: left ? "left" : "right",
        className: "dep-edge " + branch.type,
      });
    }
    return { nodes, edges };
  }, [name, branches, period, compact, layout, onOverflow]);
  // Open around the root and nearby connections. Fit graph still shows every row.
  const initialFit = useMemo(
    () => ({
      ...fitOptions,
      nodes:
        nodes.length > 15
          ? nodes.filter((node) => Math.abs(node.position.y) <= 220)
          : undefined,
    }),
    [nodes],
  );
  return (
    <ReactFlow
      aria-label={"Dependencies of " + name}
      defaultNodes={nodes}
      defaultEdges={edges}
      nodeTypes={nodeTypes}
      fitView
      fitViewOptions={initialFit}
      minZoom={minZoom}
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
      <Toolbar initial={nodes} edges={edges} />
    </ReactFlow>
  );
}
export default function DependencyCanvas(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [availableLayout, setAvailableLayout] = useState<ColumnLayout>();
  const [fourColumns, setFourColumns] = useState(true);
  const leafCount = props.branches.reduce(
    (count, b) => count + b.shown + Number(b.total > b.shown),
    0,
  );
  const canSpread = availableLayout === "four" && leafCount > 10;
  const layout =
    availableLayout === "four" && !(canSpread && fourColumns)
      ? "two"
      : availableLayout;
  useEffect(() => {
    const el = host.current!;
    const resize = () => {
      const width = el.clientWidth;
      setAvailableLayout(width < 600 ? "mobile" : width < 840 ? "two" : "four");
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      <div className="dep-legend">
        {!props.branches.length && <b>{props.emptyLabel}</b>}
        {props.branches.map((b) => (
          <span key={b.type} className={b.type}>
            {b.label} <b>{b.total}</b>
          </span>
        ))}
        <small>Drag to move · Scroll or pinch to zoom</small>
        {canSpread && (
          <label className="dep-columns">
            <input
              type="checkbox"
              checked={fourColumns}
              onChange={(e) => setFourColumns(e.currentTarget.checked)}
            />
            Four columns
          </label>
        )}
      </div>
      <div ref={host} className="dep-canvas">
        {layout && <Diagram layout={layout} {...props} />}
      </div>
    </>
  );
}
