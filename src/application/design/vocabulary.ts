import type { NamedAssertion, RdfStatement } from "../ports/turtle-parser.js";
import { owl, rdfType, rdfs } from "../ontology/rdf-vocabulary.js";

export const lattice = "urn:lattice:";
export const types = ["BoundedContext", "Aggregate", "Command", "DomainEvent", "Reaction"] as const;
export type ResourceType = typeof types[number];

const relationships = {
  inContext: ["Aggregate", "BoundedContext"],
  references: ["Aggregate", "Aggregate"],
  handledBy: ["Command", "Aggregate"],
  publishedBy: ["DomainEvent", "Aggregate"],
  emits: ["Command", "DomainEvent"],
  subscribesTo: ["Reaction", "DomainEvent"],
  triggers: ["Reaction", "Command"],
} as const satisfies Record<string, readonly [ResourceType, ResourceType]>;

// Class IRIs identify business types. Linking to them by annotation avoids
// turning a business class into an example individual of the design model.
const metadata = ["name", "purpose", "reason", "invariant", "root", "entity", "valueObject"] as const;
export const fields = new Set([...Object.keys(relationships), ...metadata].map(key => lattice + key));
export const resourceTypes = new Map(types.map(type => [lattice + type, type]));

export function link({ subject, predicate, value }: {
  readonly subject: string; readonly predicate: string; readonly value: string;
}): NamedAssertion {
  return { subject, predicate, object: { kind: "iri", value } };
}

function vocabulary() {
  const result: NamedAssertion[] = [];
  for (const [i, type] of types.entries()) {
    const subject = lattice + type;
    result.push(link({ subject, predicate: rdfType, value: owl + "Class" }));
    for (const other of types.slice(i + 1)) {
      result.push(link({ subject, predicate: owl + "disjointWith", value: lattice + other }));
    }
  }
  for (const [name, [domain, range]] of Object.entries(relationships)) {
    const subject = lattice + name;
    result.push(link({ subject, predicate: rdfType, value: owl + "ObjectProperty" }),
      link({ subject, predicate: rdfs + "domain", value: lattice + domain }),
      link({ subject, predicate: rdfs + "range", value: lattice + range }));
  }
  for (const name of metadata) {
    result.push(link({ subject: lattice + name, predicate: rdfType, value: owl + "AnnotationProperty" }));
  }
  return result;
}

export const axioms = vocabulary();

export function matchesAxiom({ statement, axiom }: { readonly statement: RdfStatement; readonly axiom: NamedAssertion }) {
  return statement.subject.kind === "iri" && statement.subject.value === axiom.subject &&
    statement.predicate === axiom.predicate && statement.object.kind === "iri" && statement.object.value === axiom.object.value;
}
