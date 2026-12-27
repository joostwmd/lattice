import { LatticeError } from "../errors.js";
import type { ConceptIri } from "../ontology/concept-iri.js";

export interface AggregateMember {
  readonly iri: ConceptIri;
  readonly role: "entity" | "valueObject";
}

export interface AggregateReference {
  readonly targetContext: string;
  readonly targetRootIri: ConceptIri;
}

export interface AggregateDefinition {
  readonly context: string;
  readonly name: string;
  readonly rootIri: ConceptIri;
  readonly invariants: readonly string[];
  readonly members?: readonly AggregateMember[] | undefined;
  readonly references?: readonly AggregateReference[] | undefined;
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
  if (!context.trim() || !name.trim() || invariants.some(rule => !rule.trim())
    || new Set(invariants).size !== invariants.length) {
    throw new LatticeError({ code: "INVALID_DESIGN" });
  }
  const seen = new Set([rootIri]);
  for (const { iri, role } of definition.members ?? []) {
    if (!classes.has(iri)) throw new LatticeError({ code: "UNKNOWN_CLASS" });
    if (seen.has(iri) || (role !== "entity" && role !== "valueObject")) {
      throw new LatticeError({ code: "INVALID_DESIGN" });
    }
    seen.add(iri);
  }
}
