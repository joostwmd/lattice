import type { Inferences } from "../../../application/ports/ontology-validator.js";
import { Fragment, useMemo } from "react";
import {
  Background, BackgroundVariant, BaseEdge, Handle, Position,
  ReactFlow, useReactFlow, useViewport, type EdgeProps, type NodeProps,
} from "@xyflow/react";
import { Box, Maximize, Minus, Plus, TriangleAlert } from "lucide-react";
import type { OntologyProjection } from "../../../application/use-cases/read-ontology/contract.js";
import { Button } from "../components/ui/button";
import { terms } from "./terminology";
import { iriLabel } from "./iri-label";
import { graphElements, maxVisibleAttributes, type ClassNode, type PropertyLabel, type PropertyEdge } from "./graph-layout";

function ConceptNode({ data, selected }: NodeProps<ClassNode>) {
  const attributes = data.attributes;
  const state = data.impossible ? " impossible" : data.endpoint ? " endpoint" : "";
  return (
    <>
      <div className={`concept${state}`} data-selected={selected}>
        <button className="concept-heading" type="button" aria-pressed={selected} title={data.iri}>
          <span className="concept-glyph">{data.impossible ? <TriangleAlert size={21} /> : <Box size={21} strokeWidth={1.6} />}</span>
          <span className="concept-copy">
            <strong>{iriLabel({ iri: data.iri })}</strong>
            <span title={data.impossible ? terms.impossible.technical : terms.type.technical}>
              {data.impossible ? terms.impossible.label : terms.type.label}
              {!data.impossible && data.ruleCount > 0 && ` · ${data.ruleCount} ${data.ruleCount === 1 ? "rule" : "rules"}`}
            </span>
          </span>
        </button>
        {attributes.length > 0 && <div className="concept-attributes">
          {attributes.slice(0, maxVisibleAttributes).map(({ iri, datatypeIri }) => (
            <button type="button" key={iri} data-attribute={iri} title={iri} aria-pressed={data.selectedAttribute === iri}>
              <span>{iriLabel({ iri })}</span><code>{iriLabel({ iri: datatypeIri })}</code>
            </button>
          ))}
          {attributes.length > maxVisibleAttributes && (
            <button type="button" className="more-attributes">+{attributes.length - maxVisibleAttributes} more in inspector</button>
          )}
        </div>}
      </div>
      {Object.values(Position).map(side => (
        <Fragment key={side}>
          <Handle id={`from-${side}`} type="source" position={side} isConnectable={false} aria-hidden="true" />
          <Handle id={`to-${side}`} type="target" position={side} isConnectable={false} aria-hidden="true" />
        </Fragment>
      ))}
    </>
  );
}

function PropertyLabelNode({ data, selected }: NodeProps<PropertyLabel>) {
  return (
    <button className="property-label" type="button" aria-label={data.description} title={data.iri} aria-pressed={selected}>
      {data.labelText}
    </button>
  );
}

function PropertyArrow({ id, data, markerEnd, style, selected }: EdgeProps<PropertyEdge>) {
  if (!data) return null;
  return <BaseEdge id={id} path={data.path} markerEnd={markerEnd ?? ""} style={selected ? { ...style, strokeWidth: 3 } : style} />;
}

type InferredEdge = import("@xyflow/react").Edge<{ readonly path: string; readonly x: number; readonly y: number }, "inferred">;
function InferredLink({ id, data, markerEnd, style, label }: EdgeProps<InferredEdge>) {
  if (!data) return null;
  return <BaseEdge id={id} path={data.path} markerEnd={markerEnd ?? ""} style={style}
    label={label} labelX={data.x} labelY={data.y} labelStyle={{ fill: "#633c96", fontSize: 12, fontWeight: 600 }}
    labelBgStyle={{ fill: "#f5efff" }} labelBgPadding={[5, 3]} labelBgBorderRadius={4} />;
}

const nodeTypes = { concept: ConceptNode, propertyLabel: PropertyLabelNode };
const edgeTypes = { property: PropertyArrow, inferred: InferredLink };
const fitOptions = { padding: 0.18, maxZoom: 1.15 };

export function GraphControls() {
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

export function OntologyGraph({ projection, impossibleIris, selection, select, asserted, inferences, showInferred, viewport }: {
  readonly viewport: import("@xyflow/react").Viewport | undefined;
  readonly showInferred: boolean;
  readonly asserted: boolean;
  readonly inferences: Inferences | undefined;
  readonly projection: OntologyProjection;
  readonly impossibleIris: ReadonlySet<string>;
  readonly selection: string | null;
  readonly select: (args: { readonly iri: string | null }) => void;
}) {
  const graph = useMemo(() => graphElements({ projection, inferences }), [projection, inferences]);
  const property = projection.objectProperties?.find(p => p.iri === selection);
  const attribute = projection.dataProperties?.find(p => p.iri === selection);
  const nodes = useMemo(() => graph.nodes.filter(node => asserted || node.type === "concept").map(node => {
    const selected = node.data.iri === selection;
    if (node.type === "propertyLabel") return { ...node, selected };
    const iri = node.data.iri;
    const endpoint = iri === property?.domainIri || iri === property?.rangeIri || iri === attribute?.domainIri;
    return { ...node, selected, data: { ...node.data, impossible: impossibleIris.has(iri), endpoint, selectedAttribute: attribute?.iri ?? null } };
  }), [graph, asserted, selection, property, attribute, impossibleIris]);
  const edges = useMemo(() => graph.edges
    .filter(edge => edge.type === "inferred" ? showInferred : asserted)
    .map(edge => edge.type === "property" ? { ...edge, selected: edge.data?.iri === selection } : edge),
    [graph, selection, asserted, showInferred]);
  return (
    <ReactFlow<ClassNode | PropertyLabel>
      nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
      {...(viewport ? { defaultViewport: viewport } : { fitView: true })} fitViewOptions={fitOptions} minZoom={0.05} maxZoom={3}
      nodesDraggable={false} nodesConnectable={false} nodesFocusable={false}
      edgesReconnectable={false} edgesFocusable={false} elementsSelectable={false}
      deleteKeyCode={null} panOnDrag zoomOnScroll preventScrolling
      onNodeClick={(event, node) => {
        const row = event.target instanceof Element ? event.target.closest("[data-attribute]") : null;
        select({ iri: row?.getAttribute("data-attribute") ?? node.data.iri });
      }}
      onEdgeClick={(_, edge) => {
        if (edge.type === "property" && typeof edge.data?.iri === "string") select({ iri: edge.data.iri });
      }}
      onPaneClick={() => select({ iri: null })}
      aria-label="Ontology graph" attributionPosition="bottom-right"
    >
      <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="#c6cec3" />
      <GraphControls />
    </ReactFlow>
  );
}
