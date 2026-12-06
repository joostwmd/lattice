import { Fragment, useMemo } from "react";
import { Graph as LayoutGraph, layout, type GraphLabel, type NodeLabel, type EdgeLabel } from "@dagrejs/dagre";
import {
  Background, BackgroundVariant, Handle, MarkerType, Position,
  ReactFlow, useReactFlow, useViewport, type Edge, type Node, type NodeProps,
} from "@xyflow/react";
import { Box, Maximize, Minus, Plus, TriangleAlert } from "lucide-react";
import type { OntologyProjection } from "../../../application/use-cases/read-ontology/contract.js";
import { Button } from "../components/ui/button";
import { iriLabel } from "./iri-label";

const nodeWidth = 188;
const nodeHeight = 66;
type ClassNode = Node<{ readonly iri: string; readonly impossible?: boolean }, "concept">;

function ConceptNode({ data, selected }: NodeProps<ClassNode>) {
  return (
    <>
      <button className={data.impossible ? "concept impossible" : "concept"} type="button" aria-pressed={selected} title={data.iri}>
        <span className="concept-glyph">{data.impossible ? <TriangleAlert size={21} /> : <Box size={21} strokeWidth={1.6} />}</span>
        <span className="concept-copy">
          <strong>{iriLabel({ iri: data.iri })}</strong>
          <span>{data.impossible ? "Impossible class" : "Class"}</span>
        </span>
      </button>
      {Object.values(Position).map(side => (
        <Fragment key={side}>
          <Handle id={`from-${side}`} type="source" position={side} isConnectable={false} aria-hidden="true" />
          <Handle id={`to-${side}`} type="target" position={side} isConnectable={false} aria-hidden="true" />
        </Fragment>
      ))}
    </>
  );
}

const nodeTypes = { concept: ConceptNode };
const fitOptions = { padding: 0.18, maxZoom: 1.15 };
const subclassColor = "#527a70";
const disjointColor = "#a26336";

function graphElements({ projection }: { readonly projection: OntologyProjection }) {
  const graph = new LayoutGraph<GraphLabel, NodeLabel, EdgeLabel>();
  graph.setGraph({ rankdir: "TB", nodesep: 100, ranksep: 87 });
  graph.setDefaultEdgeLabel(() => ({}));
  const ids = new Map<string, string>();
  projection.classes.forEach(iri => {
    const id = encodeURIComponent(iri);
    ids.set(iri, id);
    graph.setNode(id, { width: nodeWidth, height: nodeHeight });
  });
  for (const { child, parent } of projection.subclassEdges) {
    graph.setEdge(ids.get(parent)!, ids.get(child)!);
  }
  layout(graph);

  const nodes: ClassNode[] = projection.classes.map(iri => {
    const id = ids.get(iri)!;
    const { x, y } = graph.node(id);
    return {
      id, type: "concept", data: { iri },
      width: nodeWidth, height: nodeHeight,
      position: { x: x! - nodeWidth / 2, y: y! - nodeHeight / 2 },
    };
  });

  const edges: Edge[] = [];
  for (const { child, parent } of projection.subclassEdges) {
    const source = ids.get(child)!;
    const target = ids.get(parent)!;
    const upwards = graph.node(source).y! >= graph.node(target).y!;
    edges.push({
      id: `sub|${source}|${target}`, source, target,
      type: "smoothstep",
      sourceHandle: child === parent ? "from-right" : upwards ? "from-top" : "from-bottom",
      targetHandle: upwards ? "to-bottom" : "to-top",
      markerEnd: { type: MarkerType.ArrowClosed, color: subclassColor, width: 14, height: 14 },
      style: { stroke: subclassColor, strokeWidth: 1.8 },
      ariaLabel: `${child} is a subclass of ${parent}`,
    });
  }
  for (const [left, right] of projection.disjointPairs) {
    const source = ids.get(left)!;
    const target = ids.get(right)!;
    const toRight = graph.node(target).x! >= graph.node(source).x!;
    edges.push({
      id: `dis|${source}|${target}`, source, target,
      sourceHandle: toRight ? "from-right" : "from-left",
      targetHandle: left === right ? "to-top" : toRight ? "to-left" : "to-right",
      type: "smoothstep",
      style: { stroke: disjointColor, strokeWidth: 1.7, strokeDasharray: "5 5" },
      ariaLabel: `${left} is disjoint with ${right}`,
    });
  }
  return { nodes, edges };
}

function GraphControls() {
  const flow = useReactFlow();
  const { zoom } = useViewport();
  return (
    <div className="graph-controls" role="group" aria-label="Graph view">
      <Button variant="ghost" size="icon-sm" aria-label="Zoom out" title="Zoom out" onClick={() => void flow.zoomOut()}><Minus /></Button>
      <span className="zoom-value">{Math.round(zoom * 100)}%</span>
      <Button variant="ghost" size="icon-sm" aria-label="Zoom in" title="Zoom in" onClick={() => void flow.zoomIn()}><Plus /></Button>
      <span className="control-divider" />
      <Button variant="ghost" size="icon-sm" aria-label="Fit graph to view" title="Fit graph to view" onClick={() => void flow.fitView(fitOptions)}><Maximize /></Button>
    </div>
  );
}

export function OntologyGraph({ projection, impossibleIris, selection, select }: {
  readonly projection: OntologyProjection;
  readonly impossibleIris: ReadonlySet<string>;
  readonly selection: string | null;
  readonly select: (args: { readonly iri: string | null }) => void;
}) {
  const graph = useMemo(() => graphElements({ projection }), [projection]);
  const nodes = useMemo(
    () => graph.nodes.map(node => ({ ...node, data: { ...node.data, impossible: impossibleIris.has(node.data.iri) }, selected: node.data.iri === selection })),
    [graph, selection, impossibleIris],
  );
  return (
    <ReactFlow<ClassNode>
      nodes={nodes} edges={graph.edges} nodeTypes={nodeTypes}
      fitView fitViewOptions={fitOptions} minZoom={0.05} maxZoom={3}
      nodesDraggable={false} nodesConnectable={false} nodesFocusable={false}
      edgesReconnectable={false} edgesFocusable={false} elementsSelectable={false}
      deleteKeyCode={null} panOnDrag zoomOnScroll preventScrolling
      onNodeClick={(_, node) => select({ iri: node.data.iri })}
      onPaneClick={() => select({ iri: null })}
      aria-label="Ontology graph" attributionPosition="bottom-right"
    >
      <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="#c6cec3" />
      <GraphControls />
    </ReactFlow>
  );
}
