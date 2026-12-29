import type { Aggregate } from "../../../../domain/design/aggregate.js";
import type { BoundedContext } from "../../../../domain/design/bounded-context.js";
import type { Model } from "../model-client";
import { behaviorMap } from "./behavior";

export type Scope =
  | { readonly kind: "project" }
  | { readonly kind: "event"; readonly eventIri: string }
  | { readonly kind: "trace"; readonly commandIri: string }
  | { readonly kind: "context"; readonly context: string }
  | { readonly kind: "aggregate"; readonly context: string; readonly rootIri: string }
  | { readonly kind: "ontology" };

export type Context = {
  readonly name: string;
  readonly definition: BoundedContext | undefined;
  readonly aggregates: readonly Aggregate[];
};

export function designMap({ projection }: Pick<Model, "projection">) {
  const behavior = behaviorMap(projection);
  const groups = Map.groupBy(projection.aggregates ?? [], item => item.context);
  const definitions = new Map(projection.contexts?.map(item => [item.name, item]));
  // Older projects name the context on the aggregate alone.
  const names = new Set([...definitions.keys(), ...groups.keys()]);
  const contexts = [...names].sort().map(name => ({
    name, definition: definitions.get(name), aggregates: groups.get(name) ?? [],
  }));
  function aggregate({ context, rootIri }: Pick<Aggregate, "context" | "rootIri">) {
    return groups.get(context)?.find(item => item.rootIri === rootIri);
  }
  function resolve(scope: Scope): Scope {
    if (scope.kind === "ontology" || !contexts.length) return { kind: "ontology" };
    if (scope.kind === "event") return behavior.byEvent.has(scope.eventIri) ? scope : { kind: "project" };
    if (scope.kind === "trace") return behavior.byCommand.has(scope.commandIri) ? scope : { kind: "project" };
    if (scope.kind === "project" || !names.has(scope.context)) return { kind: "project" };
    if (scope.kind === "aggregate" && !aggregate(scope)) return { kind: "context", context: scope.context };
    return scope;
  }
  function targets({ references }: Aggregate) {
    return (references ?? []).flatMap(({ targetContext, targetRootIri }) =>
      aggregate({ context: targetContext, rootIri: targetRootIri }) ?? []);
  }
  return { contexts, aggregate, resolve, targets, behavior };
}

export type DesignMap = ReturnType<typeof designMap>;

export function roleIn({ aggregate, iri }: { readonly aggregate: Aggregate; readonly iri: string }) {
  if (aggregate.rootIri === iri) return "Root";
  const member = aggregate.members?.find(item => item.iri === iri);
  if (member) return member.role === "entity" ? "Entity" : "Value object";
}

export function aggregateScope({ context, rootIri }: Aggregate): Scope {
  return { kind: "aggregate", context, rootIri };
}
