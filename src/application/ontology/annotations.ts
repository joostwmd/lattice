import { z } from "zod";
import { LatticeError } from "../../domain/errors.js";
import type { Aggregate, ClassDecision } from "../../domain/ontology/ontology.js";
import type { RdfStatement } from "../ports/turtle-parser.js";

export const rdfType = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
export const rdfs = "http://www.w3.org/2000/01/rdf-schema#";
export const owl = "http://www.w3.org/2002/07/owl#";
const reasonProperty = "urn:lattice:changeReason";
const aggregateProperty = "urn:lattice:aggregate";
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

export function isDeclaration({ subject, predicate, object }: RdfStatement) {
  return subject.kind === "iri" && (subject.value === reasonProperty || subject.value === aggregateProperty)
    && predicate === rdfType && object.kind === "iri" && object.value === annotationType;
}

export function readAnnotations({ statements }: { readonly statements: readonly RdfStatement[] }) {
  const aggregates: Aggregate[] = [];
  const classDecisions: ClassDecision[] = [];
  for (const { subject, predicate, object } of statements) {
    if (predicate !== reasonProperty && predicate !== aggregateProperty) continue;
    if (subject.kind !== "iri" || object.kind !== "literal" || object.datatype !== "http://www.w3.org/2001/XMLSchema#string") {
      throw new LatticeError({ code: "INVALID_DESIGN" });
    }
    try {
      if (predicate === reasonProperty) {
        classDecisions.push({ iri: subject.value, reason: reasonSchema.parse(object.value) });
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
  };
}

export function isDesignAnnotation(statement: RdfStatement) {
  return statement.predicate === reasonProperty || statement.predicate === aggregateProperty || isDeclaration(statement);
}
