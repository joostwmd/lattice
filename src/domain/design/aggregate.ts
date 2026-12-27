import { LatticeError } from "../errors.js";
import type { ConceptIri } from "../ontology/concept-iri.js";

export interface AggregateDefinition {
  readonly context: string;
  readonly name: string;
  readonly rootIri: ConceptIri;
  readonly invariants: readonly string[];
}

export interface Aggregate extends AggregateDefinition {
  readonly reason: string;
}

export function checkAggregate({ definition, classes }: {
  readonly definition: AggregateDefinition;
  readonly classes: ReadonlySet<ConceptIri>;
}) {
  const { context, name, rootIri, invariants } = definition;
  if (!classes.has(rootIri)) throw new LatticeError({ code: "UNKNOWN_CLASS" });
  if (!context.trim() || !name.trim() || !invariants.length || invariants.some(rule => !rule.trim())
    || new Set(invariants).size !== invariants.length) {
    throw new LatticeError({ code: "INVALID_DESIGN" });
  }
}
