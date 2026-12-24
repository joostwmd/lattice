import type { ConceptIri } from "./concept-iri.js";

export interface ObjectProperty {
  readonly iri: ConceptIri;
  readonly domainIri: ConceptIri;
  readonly rangeIri: ConceptIri;
}

export interface PropertyDecision {
  readonly iri: ConceptIri;
  readonly reason: string;
}
