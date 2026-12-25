import type { ConceptIri } from "./concept-iri.js";

export const xsd = "http://www.w3.org/2001/XMLSchema#";
export const supportedDatatypes = [
  `${xsd}string`, `${xsd}integer`, `${xsd}decimal`, `${xsd}boolean`, `${xsd}dateTime`,
] as const;

export interface DataProperty {
  readonly iri: ConceptIri;
  readonly domainIri: ConceptIri;
  readonly datatypeIri: typeof supportedDatatypes[number];
}

export interface ObjectProperty {
  readonly iri: ConceptIri;
  readonly domainIri: ConceptIri;
  readonly rangeIri: ConceptIri;
}

export interface PropertyDecision {
  readonly iri: ConceptIri;
  readonly reason: string;
}
