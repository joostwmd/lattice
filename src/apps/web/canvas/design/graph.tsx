import { useEffect, useMemo, useState } from "react";
import { Background, BackgroundVariant, Handle, Position, ReactFlow, type NodeProps } from "@xyflow/react";
import { ArrowUpRight, Box, Boxes, ChevronRight, Diamond, Layers, Link2, PackageOpen, TriangleAlert } from "lucide-react";
import { GraphControls } from "../graph";
import { iriLabel } from "../iri-label";
import { aggregateScope, roleIn } from "./map";
import { designLayout, type Card } from "./layout";
import { useNavigation } from "./navigation";

function DesignCard({ data }: { readonly data: Card["data"] }) {
  const { open, select, iri: selected, impossibleIris } = useNavigation();
  const Icon = data.kind === "context" ? Layers : data.kind === "reference" ? Link2 : Boxes;
  const name = data.kind === "context" ? data.context.name : data.aggregate.name;
  const target = data.kind === "context" ? { kind: "context" as const, context: name } : aggregateScope(data.aggregate);
  const caption = data.kind === "context" ? "Bounded context" : data.kind === "reference" ? data.aggregate.context : "Aggregate";
  const heading = <>
    <span className="design-icon"><Icon size={20} /></span>
    <span><small>{caption}</small><strong title={name}>{name}</strong></span>
    {data.kind !== "members" && <ArrowUpRight size={17} />}
  </>;
  return (
    <div className={"design-card " + data.kind}>
      {data.kind === "members"
        ? <div className="design-heading">{heading}</div>
        : <button type="button" className="design-heading" aria-label={"Open " + caption + " " + name}
            onClick={() => open({ scope: target })}>{heading}</button>}
      {data.kind === "context" ? <>
        <p title={data.context.definition?.purpose}>{data.context.definition?.purpose ?? "No purpose recorded."}</p>
        <div className="card-rows nowheel">
          {data.context.aggregates.map(item =>
            <button type="button" key={item.rootIri} onClick={() => open({ scope: aggregateScope(item) })}>
              <Boxes size={15} /><span>{item.name}</span><ChevronRight size={15} />
            </button>)}
        </div>
      </> : data.kind === "members" ?
        <div className="card-rows nowheel">
          {[data.aggregate.rootIri, ...(data.aggregate.members ?? []).map(m => m.iri)].map(iri => {
            const role = roleIn({ aggregate: data.aggregate, iri });
            const Glyph = impossibleIris.has(iri) ? TriangleAlert : role === "Value object" ? Diamond : Box;
            return <button type="button" key={iri} title={iri} aria-pressed={selected === iri}
              onClick={() => select({ iri })}>
              <Glyph size={17} /><span>{iriLabel({ iri })}</span><small>{role}</small>
              {impossibleIris.has(iri) && <small className="impossible-tag">Impossible</small>}
            </button>;
          })}
        </div> : <>
          <div className="design-root" title={data.aggregate.rootIri}>Root · {iriLabel({ iri: data.aggregate.rootIri })}</div>
          {data.kind === "aggregate" && <div className="card-rows">
            <button type="button" onClick={() => open({ scope: target })}>
              <span>{data.aggregate.members?.length ? data.aggregate.members.length + 1 + " types inside" : "1 type inside"}</span><ChevronRight size={15} />
            </button>
          </div>}
        </>}
    </div>
  );
}

function FlowCard({ data }: NodeProps<Card>) {
  return <>
    <Handle type="target" position={Position.Left} isConnectable={false} />
    <DesignCard data={data} />
    <Handle type="source" position={Position.Right} isConnectable={false} />
  </>;
}

function CompactMap({ nodes, edges }: ReturnType<typeof designLayout>) {
  const { open } = useNavigation();
  return <div className="compact-map">
    {nodes.filter(node => node.data.kind !== "reference").map(node =>
      <div key={node.id}>
        <DesignCard data={node.data} />
        {edges.filter(edge => edge.source === node.id).map(edge => {
          const target = nodes.find(item => item.id === edge.target)!.data;
          const context = target.kind === "context";
          return <button type="button" className="compact-reference" key={edge.id}
            onClick={() => open({ scope: context ? { kind: "context", context: target.context.name } : aggregateScope(target.aggregate) })}>
            <Link2 size={14} />References {context ? target.context.name : target.aggregate.context + " / " + target.aggregate.name}
          </button>;
        })}
      </div>)}
  </div>;
}

const nodeTypes = { design: FlowCard };
export function DesignGraph() {
  const { scope, map, viewport, select } = useNavigation();
  const [media] = useState(() => window.matchMedia("(max-width: 740px)"));
  const [compact, setCompact] = useState(media.matches);
  useEffect(() => {
    const resize = () => setCompact(media.matches);
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, [media]);
  const graph = useMemo(() => designLayout({ scope, map }), [map, scope]);
  if (!graph.nodes.length) return <div className="empty-graph"><PackageOpen size={32} />
    <h2>No aggregates yet</h2><p>This context has a purpose. Its boundaries can be filled in later.</p></div>;
  if (compact) return <CompactMap {...graph} />;
  return (
    <ReactFlow<Card> {...graph} nodeTypes={nodeTypes} {...(viewport ? { defaultViewport: viewport } : { fitView: true })}
      fitViewOptions={{ padding: 0.18, maxZoom: 1.15 }} minZoom={0.05} maxZoom={3}
      nodesDraggable={false} nodesConnectable={false} nodesFocusable={false}
      edgesReconnectable={false} edgesFocusable={false} elementsSelectable={false}
      deleteKeyCode={null} onPaneClick={() => select({ iri: null })}
      aria-label="Design map" attributionPosition="bottom-right">
      <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="#c6cec3" />
      <GraphControls />
    </ReactFlow>
  );
}
