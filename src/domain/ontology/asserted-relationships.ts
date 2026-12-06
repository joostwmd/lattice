import type { ConceptIri } from "./concept-iri.js";

export interface AssertedRelationships {
  readonly subclassEdges: readonly {
    readonly child: ConceptIri;
    readonly parent: ConceptIri;
  }[];
  readonly disjointPairs: readonly (readonly [ConceptIri, ConceptIri])[];
}

export function disjointDirectParents({ iri, relationships }: {
  readonly iri: ConceptIri;
  readonly relationships: AssertedRelationships;
}) {
  const parents = new Set(relationships.subclassEdges.filter(edge => edge.child === iri).map(edge => edge.parent));
  return relationships.disjointPairs.filter(([left, right]) => parents.has(left) && parents.has(right));
}
