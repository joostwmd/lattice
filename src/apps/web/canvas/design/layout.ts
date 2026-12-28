import { Graph, layout, type GraphLabel, type NodeLabel, type EdgeLabel } from "@dagrejs/dagre";
import { MarkerType, type Edge, type Node } from "@xyflow/react";
import type { Aggregate } from "../../../../domain/design/aggregate.js";
import type { Context, DesignMap, Scope } from "./map";

export type Card = Node<{
  readonly kind: "context";
  readonly context: Context;
} | {
  readonly kind: "aggregate" | "reference" | "members";
  readonly aggregate: Aggregate;
}, "design">;

function aggregateId({ context, rootIri }: Aggregate) {
  return JSON.stringify([context, rootIri]);
}

export function designLayout({ scope, map }: { readonly scope: Scope; readonly map: DesignMap }) {
  const graph = new Graph<GraphLabel, NodeLabel, EdgeLabel>();
  graph.setGraph({ rankdir: "LR", nodesep: 36, ranksep: 100 });
  graph.setDefaultEdgeLabel(() => ({}));
  const cards = new Map<string, Card["data"]>();
  const edges = new Map<string, Edge>();
  function connect({ source, target }: { readonly source: string; readonly target: string }) {
    if (source === target) return;
    const id = JSON.stringify([source, target]);
    graph.setEdge(source, target);
    edges.set(id, {
      id, source, target, type: "default",
      markerEnd: { type: MarkerType.ArrowClosed, color: "#517a96", width: 18, height: 18 },
      style: { stroke: "#517a96", strokeDasharray: "6 4", strokeWidth: 1.6 },
    });
  }
  if (scope.kind === "project") {
    for (const context of map.contexts) {
      const source = JSON.stringify([context.name]);
      cards.set(source, { kind: "context", context });
      for (const item of context.aggregates) {
        for (const target of map.targets(item)) connect({ source, target: JSON.stringify([target.context]) });
      }
    }
  } else if (scope.kind === "context" || scope.kind === "aggregate") {
    const items = map.contexts.find(c => c.name === scope.context)?.aggregates ?? [];
    for (const aggregate of items) {
      if (scope.kind === "aggregate" && aggregate.rootIri !== scope.rootIri) continue;
      const source = aggregateId(aggregate);
      cards.set(source, { kind: scope.kind === "context" ? "aggregate" : "members", aggregate });
      for (const reference of map.targets(aggregate)) {
        const target = aggregateId(reference);
        if (!cards.has(target)) cards.set(target, { kind: "reference", aggregate: reference });
        connect({ source, target });
      }
    }
  }

  for (const [id, data] of cards) {
    const rows = data.kind === "context" ? data.context.aggregates.length
      : data.kind === "members" ? (data.aggregate.members?.length ?? 0) + 1 : 0;
    const height = data.kind === "context" ? 156 + Math.min(rows, 5) * 38
      : data.kind === "members" ? 108 + Math.min(rows, 8) * 48 : data.kind === "reference" ? 110 : 150;
    graph.setNode(id, { width: data.kind === "members" ? 340 : 254, height });
  }
  if (cards.size) layout(graph);
  const nodes: Card[] = [...cards].map(([id, data]) => {
    const { x, y, width, height } = graph.node(id);
    return { id, data, type: "design", width: width!, height: height!, position: { x: x! - width! / 2, y: y! - height! / 2 } };
  });
  return { nodes, edges: [...edges.values()] };
}
