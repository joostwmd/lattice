import { z } from "zod";
import { LatticeError } from "../../domain/errors.js";
import type { Aggregate, ClassDecision, OntologyChange, SubclassRemoval } from "../../domain/ontology/ontology.js";
import type { Assertion, RdfStatement } from "../ports/turtle-parser.js";

export const rdfType = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
export const rdfs = "http://www.w3.org/2000/01/rdf-schema#";
export const owl = "http://www.w3.org/2002/07/owl#";
const reasonProperty = "urn:lattice:changeReason";
const aggregateProperty = "urn:lattice:aggregate";
const removalProperty = "urn:lattice:removedSubclassOf";
const annotationProperties = { addSubclass: reasonProperty, defineAggregate: aggregateProperty, removeSubclassOf: removalProperty };
const properties = new Set(Object.values(annotationProperties));
const annotationType = owl + "AnnotationProperty";

const text = z.string().trim().min(1).refine(value => value.isWellFormed());
export const reasonSchema = text.max(2000);
export const aggregateFields = {
  context: text.max(120),
  name: text.max(120),
  invariants: z.array(text.max(1000)).min(1).max(50),
};
const definition = z.strictObject({ ...aggregateFields, reason: reasonSchema });
export const aggregateSchema = definition.extend({ rootIri: z.string() });
export const decisionSchema = z.strictObject({ iri: z.string(), reason: reasonSchema });
const removal = z.strictObject({ parentIri: z.string().regex(/^[A-Za-z][A-Za-z0-9+.-]*:/), reason: reasonSchema });
export const removalSchema = removal.extend({ iri: z.string() });

export function isDeclaration({ subject, predicate, object }: RdfStatement) {
  return subject.kind === "iri" && properties.has(subject.value)
    && predicate === rdfType && object.kind === "iri" && object.value === annotationType;
}

export function readAnnotations({ statements }: { readonly statements: readonly RdfStatement[] }) {
  const aggregates: Aggregate[] = [];
  const classDecisions: ClassDecision[] = [];
  const subclassRemovals: SubclassRemoval[] = [];
  for (const { subject, predicate, object } of statements) {
    if (!properties.has(predicate)) continue;
    if (subject.kind !== "iri" || object.kind !== "literal" || object.datatype !== "http://www.w3.org/2001/XMLSchema#string") {
      throw new LatticeError({ code: "INVALID_DESIGN" });
    }
    try {
      if (predicate === reasonProperty) {
        classDecisions.push({ iri: subject.value, reason: reasonSchema.parse(object.value) });
      } else if (predicate === removalProperty) {
        subclassRemovals.push({ iri: subject.value, ...removal.parse(JSON.parse(object.value)) });
      } else {
        const data = definition.parse(JSON.parse(object.value));
        aggregates.push({ rootIri: subject.value, ...data });
      }
    } catch (cause) {
      throw new LatticeError({ code: "INVALID_DESIGN", cause });
    }
  }
  return {
    ...(aggregates.length ? { aggregates } : {}),
    ...(classDecisions.length ? { classDecisions } : {}),
    ...(subclassRemovals.length ? { subclassRemovals } : {}),
  };
}

export function changeAssertions({ statements, change, reason }: {
  readonly statements: readonly RdfStatement[];
  readonly change: OntologyChange;
  readonly reason: string;
}): Assertion[] {
  const assertions: Assertion[] = [];
  const property = annotationProperties[change.kind];
  if (!statements.some(statement => statement.subject.value === property && isDeclaration(statement))) {
    assertions.push({ subject: property, predicate: rdfType, object: { kind: "iri", value: annotationType } });
  }
  if (change.kind === "addSubclass") {
    assertions.push(
      { subject: change.iri, predicate: rdfType, object: { kind: "iri", value: owl + "Class" } },
      { subject: change.iri, predicate: rdfs + "subClassOf", object: { kind: "iri", value: change.parentIri } },
      { subject: change.iri, predicate: property, object: { kind: "literal", value: reason } },
    );
  } else if (change.kind === "removeSubclassOf") {
    const value = JSON.stringify({ parentIri: change.parentIri, reason });
    assertions.push({ subject: change.iri, predicate: property, object: { kind: "literal", value } });
  } else {
    const { context, name, invariants, rootIri } = change;
    const value = JSON.stringify({ context, name, invariants, reason });
    assertions.push({ subject: rootIri, predicate: property, object: { kind: "literal", value } });
  }
  return assertions;
}

export function isDesignAnnotation(statement: RdfStatement) {
  return properties.has(statement.predicate) || isDeclaration(statement);
}
