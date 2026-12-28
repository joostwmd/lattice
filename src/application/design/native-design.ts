import { LatticeError } from "../../domain/errors.js";
import { aggregateKey, type AggregateOwner, type Command, type Decision, type DomainEvent, type Reaction } from "../../domain/design/behavior.js";
import type { Aggregate, AggregateMember } from "../../domain/design/aggregate.js";
import type { BoundedContext } from "../../domain/design/bounded-context.js";
import { owl, rdfType } from "../ontology/rdf-vocabulary.js";
import type { RdfStatement } from "../ports/turtle-parser.js";
import { aggregateSchema, commandSchema, contextSchema, eventSchema, reactionSchema } from "./design-schema.js";
import { axioms, fields, lattice, matchesAxiom, resourceTypes, type ResourceType } from "./vocabulary.js";

function invalid(): never {
  throw new LatticeError({ code: "INVALID_DESIGN" });
}

const allowed = {
  BoundedContext: ["purpose"],
  Aggregate: ["inContext", "root", "invariant", "entity", "valueObject", "references"],
  Command: ["handledBy", "emits"],
  DomainEvent: ["publishedBy"],
  Reaction: ["subscribesTo", "triggers"],
} as const;

class Resource {
  readonly iri: string;
  readonly type: ResourceType;
  readonly statements: readonly RdfStatement[];
  constructor({ iri, statements }: { readonly iri: string; readonly statements: readonly RdfStatement[] }) {
    this.iri = iri;
    this.statements = statements;
    const types = this.values({ predicate: rdfType, kind: "iri" }).filter(type => type !== owl + "NamedIndividual");
    if (types.length !== 1) invalid();
    this.type = resourceTypes.get(types[0]!) ?? invalid();
    const predicates = new Set(["name", "reason", ...allowed[this.type]].map(key => lattice + key));
    if (statements.some(s => s.predicate !== rdfType && !predicates.has(s.predicate))) invalid();
  }

  values({ predicate, kind }: { readonly predicate: string; readonly kind: "iri" | "literal" }) {
    const values: string[] = [];
    for (const statement of this.statements) {
      if (statement.predicate !== predicate) continue;
      const { object } = statement;
      if (object.kind !== kind || (object.kind === "literal" && object.datatype !== "http://www.w3.org/2001/XMLSchema#string")) invalid();
      values.push(object.value);
    }
    return values;
  }

  text({ key }: { readonly key: string }) {
    const values = this.values({ predicate: lattice + key, kind: "literal" });
    if (values.length !== 1 || !values[0]!.trim()) invalid();
    return values[0]!;
  }

  target({ key }: { readonly key: string }) {
    const values = this.values({ predicate: lattice + key, kind: "iri" });
    if (values.length !== 1) invalid();
    return values[0]!;
  }
}

export function nativeDesign({ statements }: { readonly statements: readonly RdfStatement[] }) {
  const consumed = new Set<RdfStatement>();
  const grouped = new Map<string, RdfStatement[]>();
  for (const statement of statements) {
    const { subject, predicate, object } = statement;
    if (subject.kind === "iri" && (resourceTypes.has(subject.value) || fields.has(subject.value))
      && axioms.some(axiom => matchesAxiom({ statement, axiom }))) {
      consumed.add(statement);
    } else if (fields.has(predicate) || (predicate === rdfType && object.kind === "iri" && resourceTypes.has(object.value))) {
      if (subject.kind !== "iri" || resourceTypes.has(subject.value) || fields.has(subject.value)) invalid();
      const group = grouped.get(subject.value) ?? [];
      group.push(statement);
      grouped.set(subject.value, group);
      consumed.add(statement);
    }
  }
  for (const statement of statements) {
    if (consumed.has(statement) || statement.subject.kind !== "iri" || statement.predicate !== rdfType) continue;
    const group = grouped.get(statement.subject.value);
    if (!group) continue;
    if (statement.object.kind !== "iri" || statement.object.value !== owl + "NamedIndividual") invalid();
    group.push(statement);
    consumed.add(statement);
  }
  const resources = new Map([...grouped].map(([iri, group]) => [iri, new Resource({ iri, statements: group })]));
  const contexts: BoundedContext[] = [];
  const aggregates: Aggregate[] = [];
  const commands: Decision<Command>[] = [];
  const events: Decision<DomainEvent>[] = [];
  const reactions: Decision<Reaction>[] = [];
  const contextIds = new Map<string, string>();
  const aggregateIds = new Map<string, string>();
  function owner({ iri }: { readonly iri: string }): AggregateOwner {
    const node = resources.get(iri);
    if (node?.type !== "Aggregate") invalid();
    const parent = resources.get(node.target({ key: "inContext" }));
    if (parent?.type !== "BoundedContext") invalid();
    return { context: parent.text({ key: "name" }).trim(), rootIri: node.target({ key: "root" }) };
  }
  try {
    for (const node of resources.values()) {
      const { iri, type } = node;
      const name = node.text({ key: "name" }).trim();
      if (type === "BoundedContext") {
        if (contextIds.has(name) || name.length > 120) invalid();
        contextIds.set(name, iri);
        // An aggregate can name its context before a purpose is agreed.
        if (node.statements.some(s => s.predicate === lattice + "purpose" || s.predicate === lattice + "reason")) {
          contexts.push(contextSchema.parse({ name, purpose: node.text({ key: "purpose" }), reason: node.text({ key: "reason" }) }));
        }
        continue;
      }
      const reason = node.text({ key: "reason" });
      switch (type) {
        case "Aggregate": {
          const identity = owner({ iri });
          aggregateIds.set(aggregateKey(identity), iri);
          const members: AggregateMember[] = [];
          for (const statement of node.statements) {
            if (statement.predicate !== lattice + "entity" && statement.predicate !== lattice + "valueObject") continue;
            if (statement.object.kind !== "iri") invalid();
            members.push({ iri: statement.object.value, role: statement.predicate === lattice + "entity" ? "entity" : "valueObject" });
          }
          const references = node.values({ predicate: lattice + "references", kind: "iri" }).map(target => {
            const { context, rootIri } = owner({ iri: target });
            return { targetContext: context, targetRootIri: rootIri };
          });
          aggregates.push(aggregateSchema.parse({ ...identity, name, reason,
            invariants: node.values({ predicate: lattice + "invariant", kind: "literal" }),
            ...(members.length ? { members } : {}), ...(references.length ? { references } : {}),
          }));
          break;
        }
        case "Command":
          commands.push(commandSchema.parse({ iri, name, reason, ...owner({ iri: node.target({ key: "handledBy" }) }),
            emits: node.values({ predicate: lattice + "emits", kind: "iri" }) }));
          break;
        case "DomainEvent":
          events.push(eventSchema.parse({ iri, name, reason, ...owner({ iri: node.target({ key: "publishedBy" }) }) }));
          break;
        case "Reaction":
          reactions.push(reactionSchema.parse({ iri, name, reason, eventIri: node.target({ key: "subscribesTo" }),
            commandIri: node.target({ key: "triggers" }) }));
      }
    }
  } catch (cause) {
    if (cause instanceof LatticeError) throw cause;
    throw new LatticeError({ code: "INVALID_DESIGN", cause });
  }
  return { consumed, resources, contextIds, aggregateIds, contexts, aggregates, commands, events, reactions };
}
