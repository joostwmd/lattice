import { LatticeError } from "../errors.js";
import type { OntologyState } from "./ontology.js";
import type { DataProperty } from "./property.js";

export type Fact =
  | { readonly kind: "addType"; readonly iri: string; readonly classIri: string }
  | { readonly kind: "addObjectAssertion"; readonly iri: string; readonly propertyIri: string; readonly negative?: true | undefined; readonly objectIri: string }
  | { readonly kind: "addDataAssertion"; readonly iri: string; readonly propertyIri: string; readonly negative?: true | undefined;
      readonly value: string; readonly datatypeIri: DataProperty["datatypeIri"] }
  | { readonly kind: "addSameAs" | "addDifferentFrom"; readonly iri: string; readonly otherIri: string };

export function factKey(fact: Fact) {
  if ("otherIri" in fact) return JSON.stringify([fact.kind, ...[fact.iri, fact.otherIri].sort()]);
  if ("classIri" in fact) return JSON.stringify([fact.kind, fact.iri, fact.classIri]);
  return JSON.stringify([fact.kind, fact.iri, fact.propertyIri, !!fact.negative,
    ...("objectIri" in fact ? [fact.objectIri] : [fact.datatypeIri, fact.value])]);
}

export function checkFact({ state, fact, removing }: {
  readonly state: OntologyState; readonly fact: Fact; readonly removing: boolean;
}) {
  const individuals = new Set(state.individuals);
  if (!individuals.has(fact.iri) || ("objectIri" in fact && !individuals.has(fact.objectIri))
    || ("otherIri" in fact && !individuals.has(fact.otherIri))) throw new LatticeError({ code: "UNKNOWN_INDIVIDUAL" });
  if ("classIri" in fact && !state.classes.includes(fact.classIri)) throw new LatticeError({ code: "UNKNOWN_CLASS" });
  if ("propertyIri" in fact) {
    const properties = fact.kind === "addDataAssertion" ? state.dataProperties : state.objectProperties;
    if (!properties?.some(p => p.iri === fact.propertyIri)) throw new LatticeError({ code: "UNKNOWN_PROPERTY" });
  }
  const key = factKey(fact);
  const exists = state.facts?.some(item => factKey(item) === key) ?? false;
  if (exists !== removing) throw new LatticeError({ code: removing ? "NOT_ASSERTED" : "FACT_ALREADY_ASSERTED" });
}
