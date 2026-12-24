import type { ObjectProperty } from "../../domain/ontology/object-property.js";
import type { NamedAssertion, RdfStatement } from "../ports/turtle-parser.js";
import { owl, rdfType, rdfs } from "./rdf-vocabulary.js";

const propertyType = owl + "ObjectProperty";
const domain = rdfs + "domain";
const range = rdfs + "range";

export function objectPropertyAssertions({ iri, domainIri, rangeIri }: ObjectProperty): NamedAssertion[] {
  return [
    { subject: iri, predicate: rdfType, object: { kind: "iri", value: propertyType } },
    { subject: iri, predicate: domain, object: { kind: "iri", value: domainIri } },
    { subject: iri, predicate: range, object: { kind: "iri", value: rangeIri } },
  ];
}

interface Definition {
  readonly domains: Set<string>;
  readonly ranges: Set<string>;
  unsupported: boolean;
}

export function readObjectProperties({ statements, classes }: {
  readonly statements: readonly RdfStatement[];
  readonly classes: ReadonlySet<string>;
}) {
  const definitions = new Map<string, Definition>();
  const consumed = new Set<RdfStatement>();
  // Domain and range also apply to other property kinds. Only an explicit
  // object property declaration selects a subject, regardless of source order.
  for (const statement of statements) {
    const { subject, predicate, object } = statement;
    if (subject.kind === "iri" && predicate === rdfType && object.kind === "iri" && object.value === propertyType) {
      definitions.set(subject.value, { domains: new Set(), ranges: new Set(), unsupported: classes.has(subject.value) });
      consumed.add(statement);
    }
  }

  for (const statement of statements) {
    const { subject, predicate, object } = statement;
    if (subject.kind !== "iri") continue;
    const definition = definitions.get(subject.value);
    if (!definition) continue;
    if (predicate === rdfType && object.kind === "iri" &&
        (object.value === owl + "DatatypeProperty" || object.value === owl + "AnnotationProperty")) {
      definition.unsupported = true;
    }
    if (predicate !== domain && predicate !== range) continue;
    consumed.add(statement);
    if (object.kind !== "iri" || definitions.has(object.value)) {
      definition.unsupported = true;
    } else {
      const endpoints = predicate === domain ? definition.domains : definition.ranges;
      endpoints.add(object.value);
    }
  }

  const objectProperties: ObjectProperty[] = [];
  const warnings: string[] = [];
  for (const iri of [...definitions.keys()].sort()) {
    const { domains, ranges, unsupported } = definitions.get(iri)!;
    if (unsupported || domains.size !== 1 || ranges.size !== 1) {
      warnings.push(`Object property <${iri}> was omitted. The canvas supports one named domain and one named range with distinct property and class IRIs.`);
      continue;
    }
    objectProperties.push({ iri, domainIri: [...domains][0]!, rangeIri: [...ranges][0]! });
  }
  return { objectProperties, warnings, consumed };
}
