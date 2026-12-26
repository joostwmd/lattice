// Display wording lives in the canvas. Keep the underlying OWL terms available on hover.
export const terms = {
  type: { label: "Type", technical: "OWL class" },
  example: { label: "Example", technical: "Named individual" },
  subclass: { label: "Is a type of", technical: "Subclass of · rdfs:subClassOf" },
  disjoint: { label: "Cannot overlap", technical: "Disjoint with · owl:disjointWith" },
  equivalent: { label: "Means the same as", technical: "Equivalent to · owl:equivalentClass" },
  instance: { label: "Is an example of", technical: "Instance of · rdf:type" },
  inverse: { label: "Reverse relationship", technical: "Inverse of · owl:inverseOf" },
  quantity: { label: "Quantity rules", technical: "Cardinality restrictions" },
  constraint: { label: "Constraints", technical: "OWL restrictions" },
  impossible: { label: "Impossible type", technical: "Unsatisfiable class" },
  conflict: { label: "Conflicting rules", technical: "Inconsistent ontology" },
  asserted: { label: "Explicitly defined", technical: "Asserted in ontology.ttl" },
  inferred: { label: "Logically derived", technical: "Inferred by HermiT from the current model" },
} as const;

type Relation = "subclass" | "disjoint" | "equivalent" | "instance";

export function describeRelation({ kind, left, right }: {
  readonly kind: Relation;
  readonly left: string;
  readonly right: string;
}) {
  const verb = terms[kind].label.toLowerCase();
  return kind === "disjoint" ? `${left} and ${right} ${verb}` : `${left} ${verb} ${right}`;
}
