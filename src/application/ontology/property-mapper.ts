import { supportedDatatypes, xsd, type DataProperty, type ObjectProperty } from "../../domain/ontology/property.js";
import type { NamedAssertion, RdfStatement } from "../ports/turtle-parser.js";
import { owl, rdfType, rdfs } from "./rdf-vocabulary.js";

const objectType = owl + "ObjectProperty";
const dataType = owl + "DatatypeProperty";
const domain = rdfs + "domain";
const range = rdfs + "range";

export function propertyAssertions(property: ObjectProperty | DataProperty): NamedAssertion[] {
  const { iri, domainIri } = property;
  const isData = "datatypeIri" in property;
  const rangeIri = isData ? property.datatypeIri : property.rangeIri;
  return [
    { subject: iri, predicate: rdfType, object: { kind: "iri", value: isData ? dataType : objectType } },
    { subject: iri, predicate: domain, object: { kind: "iri", value: domainIri } },
    { subject: iri, predicate: range, object: { kind: "iri", value: rangeIri } },
  ];
}

interface Definition {
  readonly type: string;
  readonly domains: Set<string>;
  readonly ranges: Set<string>;
  unsupported: boolean;
}

export function readProperties({ statements, classes }: {
  readonly statements: readonly RdfStatement[];
  readonly classes: ReadonlySet<string>;
}) {
  const definitions = new Map<string, Definition>();
  const consumed = new Set<RdfStatement>();
  // Collect explicit declarations first. Domain and range alone don't identify the property kind.
  for (const statement of statements) {
    const { subject, predicate, object } = statement;
    if (subject.kind !== "iri" || predicate !== rdfType || object.kind !== "iri") continue;
    if (object.value !== objectType && object.value !== dataType) continue;
    const previous = definitions.get(subject.value);
    if (previous) {
      if (previous.type !== object.value) previous.unsupported = true;
    } else {
      definitions.set(subject.value, {
        type: object.value, domains: new Set(), ranges: new Set(), unsupported: classes.has(subject.value),
      });
    }
    consumed.add(statement);
  }

  for (const statement of statements) {
    const { subject, predicate, object } = statement;
    if (subject.kind !== "iri") continue;
    const definition = definitions.get(subject.value);
    if (!definition) continue;
    if (predicate === rdfType && object.kind === "iri" && object.value === owl + "AnnotationProperty") {
      definition.unsupported = true;
    }
    if (predicate !== domain && predicate !== range) continue;
    consumed.add(statement);
    const expectsClass = predicate === domain || definition.type === objectType;
    if (object.kind !== "iri" || definitions.has(object.value) || (expectsClass && object.value.startsWith(xsd))) {
      definition.unsupported = true;
    } else {
      const endpoints = predicate === domain ? definition.domains : definition.ranges;
      endpoints.add(object.value);
    }
  }

  const objectProperties: ObjectProperty[] = [];
  const dataProperties: DataProperty[] = [];
  const warnings: string[] = [];
  for (const iri of [...definitions.keys()].sort()) {
    const { type, domains, ranges, unsupported } = definitions.get(iri)!;
    if (unsupported || domains.size !== 1 || ranges.size !== 1) {
      warnings.push(`Property <${iri}> was omitted. Expected one property kind, a named domain and a single range with distinct class and property IRIs.`);
      continue;
    }
    const domainIri = [...domains][0]!;
    const rangeIri = [...ranges][0]!;
    if (type === objectType) {
      objectProperties.push({ iri, domainIri, rangeIri });
    } else {
      const datatypeIri = supportedDatatypes.find(value => value === rangeIri);
      if (datatypeIri) dataProperties.push({ iri, domainIri, datatypeIri });
      else warnings.push(`Data property <${iri}> was omitted. The datatype <${rangeIri}> is outside the supported projection.`);
    }
  }
  return { objectProperties, dataProperties, warnings, consumed };
}
