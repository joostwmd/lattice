import { LatticeError } from "../errors.js";
import type { AssertedRelationships } from "./asserted-relationships.js";
import type { ConceptIri } from "./concept-iri.js";

export interface AggregateDefinition {
  readonly context: string;
  readonly name: string;
  readonly rootIri: ConceptIri;
  readonly invariants: readonly string[];
}

export interface Aggregate extends AggregateDefinition {
  readonly reason: string;
}

export interface ClassDecision {
  readonly iri: ConceptIri;
  readonly reason: string;
}

export interface SubclassRemoval extends ClassDecision {
  readonly parentIri: ConceptIri;
}

export interface OntologyState extends AssertedRelationships {
  readonly classes: readonly ConceptIri[];
  readonly aggregates?: readonly Aggregate[] | undefined;
  readonly classDecisions?: readonly ClassDecision[] | undefined;
  readonly subclassRemovals?: readonly SubclassRemoval[] | undefined;
}

export type OntologyChange =
  | { readonly kind: "addSubclass"; readonly iri: ConceptIri; readonly parentIri: ConceptIri }
  | { readonly kind: "removeSubclassOf"; readonly iri: ConceptIri; readonly parentIri: ConceptIri }
  | ({ readonly kind: "defineAggregate" } & AggregateDefinition);

export class Ontology {
  private readonly classes: Set<ConceptIri>;
  private readonly subclasses: Set<string>;
  private readonly names = new Set<string>();
  private readonly roots = new Set<string>();

  private constructor({ classes, subclassEdges, aggregates, classDecisions, subclassRemovals }: OntologyState) {
    this.classes = new Set(classes);
    this.subclasses = new Set(subclassEdges.map(({ child, parent }) => JSON.stringify([child, parent])));
    for (const decision of [...(classDecisions ?? []), ...(subclassRemovals ?? [])]) {
      if (!this.classes.has(decision.iri)) throw new LatticeError({ code: "INVALID_DESIGN" });
    }
    for (const aggregate of aggregates ?? []) this.registerAggregate(aggregate);
  }

  static reconstitute(state: OntologyState) {
    return new Ontology(state);
  }

  private registerAggregate({ context, name, rootIri, invariants }: AggregateDefinition) {
    if (!this.classes.has(rootIri)) throw new LatticeError({ code: "UNKNOWN_CLASS" });
    if (!context.trim() || !name.trim() || !invariants.length || invariants.some(rule => !rule.trim())
      || new Set(invariants).size !== invariants.length) {
      throw new LatticeError({ code: "INVALID_DESIGN" });
    }
    const identity = JSON.stringify([context, name]);
    const root = JSON.stringify([context, rootIri]);
    if (this.names.has(identity) || this.roots.has(root)) throw new LatticeError({ code: "DUPLICATE_AGGREGATE" });
    this.names.add(identity);
    this.roots.add(root);
  }

  apply({ change, reason }: { readonly change: OntologyChange; readonly reason: string }) {
    if (!reason.trim()) throw new LatticeError({ code: "INVALID_USE_CASE_INPUT" });
    if (change.kind === "defineAggregate") {
      this.registerAggregate(change);
      return;
    }
    const edge = JSON.stringify([change.iri, change.parentIri]);
    if (change.kind === "removeSubclassOf") {
      if (!this.subclasses.delete(edge)) throw new LatticeError({ code: "SUBCLASS_NOT_ASSERTED" });
      return;
    }
    if (this.classes.has(change.iri)) throw new LatticeError({ code: "IRI_IN_USE" });
    if (!this.classes.has(change.parentIri)) throw new LatticeError({ code: "UNKNOWN_CLASS" });
    this.classes.add(change.iri);
    this.subclasses.add(edge);
  }
}
