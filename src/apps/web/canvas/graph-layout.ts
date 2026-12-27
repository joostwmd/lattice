import type { Inferences } from "../../../application/ports/ontology-validator.js";
import { Graph as LayoutGraph, layout, type GraphLabel, type NodeLabel, type EdgeLabel } from "@dagrejs/dagre";
import { MarkerType, type Edge, type Node } from "@xyflow/react";
import type { OntologyProjection } from "../../../application/use-cases/read-ontology/contract.js";
import type { DataProperty } from "../../../domain/ontology/property.js";
import { describeRelation, terms } from "./terminology";
import { iriLabel } from "./iri-label";

export const maxVisibleAttributes = 5;
const subclassColor = "#527a70";
const disjointColor = "#a26336";
const propertyColor = "#346ba1";

export type ClassNode = Node<{
  readonly iri: string;
  readonly ruleCount: number;
  readonly attributes: readonly DataProperty[];
  readonly selectedAttribute?: string | null;
  readonly impossible?: boolean;
  readonly endpoint?: boolean;
}, "concept">;
export type PropertyLabel = Node<{ readonly iri: string; readonly description: string; readonly labelText: string }, "propertyLabel">;
export type PropertyEdge = Edge<{ readonly iri: string; readonly path: string }, "property">;

function propertyPath({ start, label, loop, reversed }: {
  readonly start: NodeLabel;
  readonly label: EdgeLabel;
  readonly loop: boolean;
  readonly reversed: boolean;
}) {
  if (loop) {
    // Leave room for the label on the right, with separate exit and entry points.
    const x = start.x! + start.width! / 2;
    const y = start.y!;
    const bend = label.x!;
    return `M ${x} ${y - 17} C ${bend} ${y - 17} ${bend} ${y - 36} ${bend} ${y} S ${bend} ${y + 17} ${x} ${y + 17}`;
  }
  const points = reversed ? label.points!.toReversed() : label.points!;
  return "M " + points.map(({ x, y }) => `${x} ${y}`).join(" L ");
}

export function graphElements({ projection, inferences }: {
  readonly projection: OntologyProjection;
  readonly inferences?: Inferences | undefined;
}) {
  const graph = new LayoutGraph<GraphLabel, NodeLabel, EdgeLabel>({ multigraph: true });
  const properties = projection.objectProperties ?? [];
  const ranksep = projection.dataProperties?.length ? 44 : properties.length ? 60 : 87;
  const overlapLabelWidth = 110;
  graph.setGraph({ rankdir: "TB", nodesep: properties.length ? 64 : overlapLabelWidth, ranksep, edgesep: 25 });
  // Keep the 10:1 ranking preference integral. Fractional cut weights can
  // leave Dagre's network simplex without a valid replacement edge.
  graph.setDefaultEdgeLabel(() => ({ weight: 10 }));
  const attributes = Map.groupBy(projection.dataProperties ?? [], field => field.domainIri);
  const rules = Map.groupBy(projection.rules ?? [], rule => rule.iri);
  const ids = new Map<string, string>();
  projection.classes.forEach(iri => {
    const id = encodeURIComponent(iri);
    ids.set(iri, id);
    const count = attributes.get(iri)?.length ?? 0;
    const rows = count > maxVisibleAttributes ? maxVisibleAttributes + 1 : count;
    graph.setNode(id, { width: count ? 218 : 188, height: 66 + 26 * rows });
  });
  for (const { child, parent } of projection.subclassEdges) {
    graph.setEdge(ids.get(parent)!, ids.get(child)!);
  }
  // Keep the subclass hierarchy near the top when a property points into it.
  // Only the layout direction can change. Arrows always run from domain to range.
  const parents = new Set(projection.subclassEdges.map(edge => edge.parent));
  const routes = properties.map(({ iri, domainIri, rangeIri }) => {
    const source = ids.get(domainIri)!;
    const target = ids.get(rangeIri)!;
    const reversed = graph.hasEdge(target, source) || (parents.has(rangeIri) && !parents.has(domainIri));
    const v = reversed ? target : source;
    const w = reversed ? source : target;
    const name = encodeURIComponent(iri);
    const restrictions = rules.get(domainIri)?.filter(rule => rule.kind === "addRestriction" &&
      rule.propertyIri === iri && !rule.equivalent && "count" in rule.restriction && !rule.restriction.targetIri);
    const cardinality = restrictions?.map(rule => {
      if (rule.kind !== "addRestriction" || !("count" in rule.restriction)) return "";
      const { count, kind } = rule.restriction;
      return kind === "min" ? "≥" + count : kind === "max" ? "≤" + count : "=" + count;
    }).join(" ");
    const labelText = iriLabel({ iri }) + (cardinality ? "  " + cardinality : "");
    const width = Math.min(196, Math.max(72, 24 + labelText.length * 8));
    graph.setEdge(v, w, { width, height: 28, labelpos: "c", weight: 10 }, name);
    return { iri, domainIri, rangeIri, source, target, reversed, v, w, name, labelText };
  });
  // Reserve lanes for indirect links and their labels in the same layout.
  // Visibility changes only filter these paths, preserving the viewer's position.
  const inferred = [
    ...(inferences?.subclassEdges.map(({ child, parent }) => ({ from: parent, to: child, kind: "subclass" as const })) ?? []),
    ...(inferences?.equivalentPairs.map(([from, to]) => ({ from, to, kind: "equivalent" as const })) ?? []),
    ...(inferences?.disjointPairs.map(([from, to]) => ({ from: to, to: from, kind: "disjoint" as const })) ?? []),
  ].flatMap(({ from, to, kind }) => {
    const v = ids.get(from);
    const w = ids.get(to);
    if (!v || !w || v === w) return [];
    const name = ["inferred", kind, v, w].join("|");
    // Arrowheads distinguish derived type links. Only symmetric links need a text label.
    const label = kind === "subclass" ? "" : terms[kind].label;
    graph.setEdge(v, w, { width: label.length * 8, height: label ? 20 : 0, labelpos: "c", weight: 1 }, name);
    return [{ from, to, v, w, name, kind, label }];
  });
  layout(graph);
  // Widen tight rows only when a label would run into one of the two type cards.
  if (properties.length && projection.disjointPairs.some(([left, right]) => {
    const a = graph.node(ids.get(left)!);
    const b = graph.node(ids.get(right)!);
    return a.y === b.y && Math.abs(a.x! - b.x!) - (a.width! + b.width!) / 2 < overlapLabelWidth;
  })) {
    graph.setGraph({ ...graph.graph(), nodesep: overlapLabelWidth });
    layout(graph);
  }

  const nodes: (ClassNode | PropertyLabel)[] = projection.classes.map(iri => {
    const id = ids.get(iri)!;
    const { x, y, width, height } = graph.node(id);
    return {
      id, type: "concept", data: { iri, ruleCount: rules.get(iri)?.length ?? 0, attributes: attributes.get(iri) ?? [] },
      width: width!, height: height!,
      // These nodes have fixed dimensions. Keep React Flow's handle measurements
      // when selection or validation replaces a controlled node.
      measured: { width: width!, height: height! },
      position: { x: x! - width! / 2, y: y! - height! / 2 },
    };
  });

  const edges: Edge[] = [];
  const labelStyle = { fill: "#365f54", fontSize: 12, fontWeight: 600 };
  const labelBgStyle = { fill: "#f2f7ee" };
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
      label: terms.subclass.label, labelStyle, labelBgStyle,
      ariaLabel: describeRelation({ kind: "subclass", left: child, right: parent }),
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
      label: terms.disjoint.label, labelStyle: { ...labelStyle, fill: "#884e23" }, labelBgStyle: { fill: "#fff4e6" },
      ariaLabel: describeRelation({ kind: "disjoint", left, right }),
    });
  }
  for (const { iri, domainIri, rangeIri, source, target, reversed, v, w, name, labelText } of routes) {
    const label = graph.edge(v, w, name);
    const path = propertyPath({ start: graph.node(source), label, loop: source === target, reversed });
    const description = `${iriLabel({ iri })} from ${iriLabel({ iri: domainIri })} to ${iriLabel({ iri: rangeIri })}`;
    // A positioned label participates in fitView, including for self-loops.
    nodes.push({
      id: `label|${name}`, type: "propertyLabel", data: { iri, description, labelText },
      width: label.width!, height: label.height!,
      position: { x: label.x! - label.width! / 2, y: label.y! - label.height! / 2 },
    });
    edges.push({
      id: `property|${name}`, type: "property", source, target,
      sourceHandle: "from-bottom", targetHandle: "to-top",
      data: { iri, path }, ariaLabel: description,
      markerEnd: { type: MarkerType.ArrowClosed, color: propertyColor, width: 12, height: 12 },
      style: { stroke: propertyColor, strokeWidth: 2, strokeLinejoin: "round" },
    } satisfies PropertyEdge);
  }
  for (const [left, right] of projection.equivalentPairs ?? []) {
    edges.push({
      id: "equiv|" + ids.get(left) + "|" + ids.get(right), source: ids.get(left)!, target: ids.get(right)!,
      sourceHandle: "from-bottom", targetHandle: "to-bottom", type: "smoothstep",
      label: terms.equivalent.label, labelStyle, labelBgStyle,
      ariaLabel: describeRelation({ kind: "equivalent", left, right }), style: { stroke: subclassColor, strokeWidth: 2 },
    });
  }
  const color = "#7950ae";
  for (const { from, to, v, w, name, kind, label } of inferred) {
    const route = graph.edge(v, w, name);
    const path = propertyPath({ start: graph.node(w), label: route, loop: false, reversed: true });
    edges.push({
      id: name, source: w, target: v, type: "inferred", sourceHandle: "from-top", targetHandle: "to-bottom",
      data: { path, x: route.x, y: route.y }, label,
      ...(kind === "subclass" ? { markerEnd: { type: MarkerType.ArrowClosed, color, width: 13, height: 13 } } : {}),
      style: { stroke: color, strokeWidth: 2, strokeDasharray: "7 5", strokeLinejoin: "round" },
      ariaLabel: terms.inferred.label + " · " + describeRelation({ kind, left: to, right: from }),
    });
  }
  return { nodes, edges };
}
