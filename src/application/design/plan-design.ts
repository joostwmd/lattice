import type { Aggregate } from "../../domain/design/aggregate.js";
import { aggregateKey, type AggregateOwner, type BehaviorChange } from "../../domain/design/behavior.js";
import type { BoundedContext } from "../../domain/design/bounded-context.js";
import type { DesignChange } from "../../domain/design/domain-design.js";
import { LatticeError } from "../../domain/errors.js";
import { owl, rdfType } from "../ontology/rdf-vocabulary.js";
import type { Assertion, RdfStatement, Removal } from "../ports/turtle-parser.js";
import { legacyRecords } from "./design-mapper.js";
import { nativeDesign } from "./native-design.js";
import { axioms, lattice, link, matchesAxiom, type ResourceType } from "./vocabulary.js";

type Edit = DesignChange | BehaviorChange | { readonly kind: "migrateDesign" };

export function planDesign({ statements, change, reason }: {
  readonly statements: readonly RdfStatement[]; readonly change: Edit; readonly reason: string;
}) {
  const { resources, contextIds, aggregateIds } = nativeDesign({ statements });
  const legacy = legacyRecords({ statements });
  const oldContexts = new Map(legacy.contexts.map(item => [item.definition.name, item]));
  const oldAggregates = new Map(legacy.aggregates.map(item => [aggregateKey(item.definition), item]));
  const added: Assertion[] = axioms.filter(axiom => !statements.some(statement => matchesAxiom({ statement, axiom })));
  const removed: Removal[] = [];
  const reserved = new Set(statements.flatMap(s => [s.subject.value, s.predicate, ...(s.object.kind === "iri" ? [s.object.value] : [])]));

  function allocate({ prefix, key }: { readonly prefix: string; readonly key: string }) {
    const base = lattice + prefix + ":" + encodeURIComponent(key);
    let iri = base;
    for (let i = 2; reserved.has(iri); i++) iri = base + ":" + i;
    reserved.add(iri);
    return iri;
  }
  function remove({ subject, predicate, object }: RdfStatement) {
    if (subject.kind !== "iri") throw new LatticeError({ code: "INVALID_DESIGN" });
    removed.push({ subject: subject.value, predicate, object });
  }
  function text({ subject, key, value }: { readonly subject: string; readonly key: string; readonly value: string }) {
    added.push({ subject, predicate: lattice + key, object: { kind: "literal", value } });
  }
  function connect({ subject, key, target }: { readonly subject: string; readonly key: string; readonly target: string }) {
    added.push(link({ subject, predicate: lattice + key, value: target }));
  }
  function resource({ subject, type, name, reason }: {
    readonly subject: string; readonly type: ResourceType; readonly name: string; readonly reason?: string | undefined;
  }) {
    resources.get(subject)?.statements.forEach(remove);
    added.push(link({ subject, predicate: rdfType, value: owl + "NamedIndividual" }),
      link({ subject, predicate: rdfType, value: lattice + type }));
    text({ subject, key: "name", value: name });
    if (reason) text({ subject, key: "reason", value: reason });
  }
  function contextId({ name, replacement }: { readonly name: string; readonly replacement?: BoundedContext }) {
    const existing = contextIds.get(name);
    if (existing && !replacement) return existing;
    const old = oldContexts.get(name);
    const definition = replacement ?? old?.definition;
    if (old) remove(old.statement);
    const subject = existing ?? allocate({ prefix: "context", key: name });
    contextIds.set(name, subject);
    resource({ subject, type: "BoundedContext", name, reason: definition?.reason });
    if (definition) text({ subject, key: "purpose", value: definition.purpose });
    return subject;
  }
  // Register identities before following references. A stored graph can contain cycles.
  const pending: Aggregate[] = [];
  function aggregateId({ owner, replacement }: { readonly owner: AggregateOwner; readonly replacement?: Aggregate }) {
    const key = aggregateKey(owner);
    const existing = aggregateIds.get(key);
    if (existing && !replacement) return existing;
    const old = oldAggregates.get(key);
    const definition = replacement ?? old?.definition;
    if (!definition) throw new LatticeError({ code: "UNKNOWN_AGGREGATE" });
    if (old) remove(old.statement);
    const subject = existing ?? allocate({ prefix: "aggregate", key: owner.context + "/" + definition.name });
    aggregateIds.set(key, subject);
    pending.push(definition);
    return subject;
  }
  function behavior({ change }: { readonly change: BehaviorChange }) {
    const subject = change.iri;
    switch (change.kind) {
      case "removeBehavior":
        if (statements.some(s => (s.subject.value === subject && !resources.get(subject)?.statements.includes(s))
          || s.predicate === subject || (s.object.kind === "iri" && s.object.value === subject))) {
          throw new LatticeError({ code: "ENTITY_REFERENCED" });
        }
        resources.get(subject)!.statements.forEach(remove);
        break;
      case "defineCommand":
      case "updateCommand":
        resource({ subject, type: "Command", name: change.name, reason });
        connect({ subject, key: "handledBy", target: aggregateId({ owner: change }) });
        for (const target of change.emits) connect({ subject, key: "emits", target });
        break;
      case "defineDomainEvent":
      case "updateDomainEvent":
        resource({ subject, type: "DomainEvent", name: change.name, reason });
        connect({ subject, key: "publishedBy", target: aggregateId({ owner: change }) });
        break;
      case "defineReaction":
      case "updateReaction":
        resource({ subject, type: "Reaction", name: change.name, reason });
        connect({ subject, key: "subscribesTo", target: change.eventIri });
        connect({ subject, key: "triggers", target: change.commandIri });
        break;
    }
  }
  switch (change.kind) {
    case "migrateDesign":
      if (!oldContexts.size && !oldAggregates.size) throw new LatticeError({ code: "NO_LEGACY_DESIGN" });
      for (const name of oldContexts.keys()) contextId({ name });
      for (const { definition } of oldAggregates.values()) aggregateId({ owner: definition });
      break;
    case "defineContext":
    case "updateContext":
      contextId({ name: change.name, replacement: { ...change, reason } });
      break;
    case "defineAggregate":
    case "updateAggregate":
      aggregateId({ owner: change, replacement: { ...change, reason } });
      break;
    default:
      behavior({ change });
  }
  for (const aggregate of pending) {
    const subject = aggregateIds.get(aggregateKey(aggregate))!;
    resource({ subject, type: "Aggregate", name: aggregate.name, reason: aggregate.reason });
    connect({ subject, key: "inContext", target: contextId({ name: aggregate.context }) });
    connect({ subject, key: "root", target: aggregate.rootIri });
    for (const value of aggregate.invariants) text({ subject, key: "invariant", value });
    for (const member of aggregate.members ?? []) connect({ subject, key: member.role, target: member.iri });
    for (const { targetContext, targetRootIri } of aggregate.references ?? []) {
      const target = aggregateId({ owner: { context: targetContext, rootIri: targetRootIri } });
      connect({ subject, key: "references", target });
    }
  }
  return { added, removed };
}
