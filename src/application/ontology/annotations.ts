import type { RuleDecision } from "../../domain/ontology/rule.js";
import { ruleSchema } from "./rule-schema.js";
import { ruleAssertion } from "./rule-mapper.js";
import { z } from "zod";
import { LatticeError } from "../../domain/errors.js";
import type { PropertyDecision } from "../../domain/ontology/property.js";
import type { Aggregate } from "../../domain/design/aggregate.js";
import type { ClassDecision, OntologyChange, RelationshipDecision, SubclassRemoval } from "../../domain/ontology/ontology.js";
import type { Assertion, RdfStatement } from "../ports/turtle-parser.js";
import { propertyAssertions } from "./property-mapper.js";
import { owl, rdfType, rdfs } from "./rdf-vocabulary.js";

const reasonProperty = "urn:lattice:changeReason";
const propertyReason = "urn:lattice:propertyReason";
const aggregateProperty = "urn:lattice:aggregate";
const removalProperty = "urn:lattice:removedSubclassOf";
const relationshipProperty = "urn:lattice:relationshipDecision";
const ruleProperty = "urn:lattice:ruleDecision";
const annotationProperties = {
  addKey: ruleProperty,
  addPropertyChain: ruleProperty,
  addClassExpression: ruleProperty,
  addPropertyCharacteristic: ruleProperty,
  addPropertyRelation: ruleProperty,
  addInverseOf: ruleProperty,
  addRestriction: ruleProperty,
  defineClassExpression: ruleProperty,
  addClass: reasonProperty,
  defineObjectProperty: propertyReason,
  defineDataProperty: propertyReason,
  addSubclass: reasonProperty,
  addSubclassOf: relationshipProperty,
  removeSubclassOf: removalProperty,
  addDisjointWith: relationshipProperty,
  removeDisjointWith: relationshipProperty,
  defineAggregate: aggregateProperty,
};
export const editReason = "urn:lattice:editReason";
const properties = new Set([...Object.values(annotationProperties), editReason]);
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
export const ruleDecisionSchema = z.strictObject({ rule: ruleSchema, reason: reasonSchema });
const reference = z.string().regex(/^[A-Za-z][A-Za-z0-9+.-]*:/);
const removal = z.strictObject({ parentIri: reference, reason: reasonSchema });
export const removalSchema = removal.extend({ iri: z.string() });
const subclass = removal.extend({ kind: z.literal("addSubclassOf") });
const disjoint = z.strictObject({
  kind: z.enum(["addDisjointWith", "removeDisjointWith"]), otherIri: reference, reason: reasonSchema,
});
const relationship = z.discriminatedUnion("kind", [subclass, disjoint]);
export const relationshipDecisionSchema = z.discriminatedUnion("kind", [
  subclass.extend({ iri: z.string() }), disjoint.extend({ iri: z.string() }),
]);

export function isDeclaration({ subject, predicate, object }: RdfStatement) {
  return subject.kind === "iri" && properties.has(subject.value)
    && predicate === rdfType && object.kind === "iri" && object.value === annotationType;
}

export function readAnnotations({ statements }: { readonly statements: readonly RdfStatement[] }) {
  const aggregates: Aggregate[] = [];
  const ruleDecisions: RuleDecision[] = [];
  const classDecisions: ClassDecision[] = [];
  const propertyDecisions: PropertyDecision[] = [];
  const subclassRemovals: SubclassRemoval[] = [];
  const relationshipDecisions: RelationshipDecision[] = [];
  for (const { subject, predicate, object } of statements) {
    if (!properties.has(predicate) || predicate === editReason) continue;
    if (subject.kind !== "iri" || object.kind !== "literal" || object.datatype !== "http://www.w3.org/2001/XMLSchema#string") {
      throw new LatticeError({ code: "INVALID_DESIGN" });
    }
    try {
      if (predicate === reasonProperty || predicate === propertyReason) {
        const decisions = predicate === reasonProperty ? classDecisions : propertyDecisions;
        decisions.push({ iri: subject.value, reason: reasonSchema.parse(object.value) });
      } else if (predicate === ruleProperty) {
        const { rule, reason } = ruleDecisionSchema.parse(JSON.parse(object.value));
        if (rule.iri !== subject.value) throw new LatticeError({ code: "INVALID_DESIGN" });
        ruleDecisions.push({ rule, reason });
      } else if (predicate === removalProperty) {
        subclassRemovals.push({ iri: subject.value, ...removal.parse(JSON.parse(object.value)) });
      } else if (predicate === relationshipProperty) {
        relationshipDecisions.push({ iri: subject.value, ...relationship.parse(JSON.parse(object.value)) });
      } else {
        const data = definition.parse(JSON.parse(object.value));
        aggregates.push({ rootIri: subject.value, ...data });
      }
    } catch (cause) {
      throw new LatticeError({ code: "INVALID_DESIGN", cause });
    }
  }
  return {
    ...(ruleDecisions.length ? { ruleDecisions } : {}),
    ...(aggregates.length ? { aggregates } : {}),
    ...(classDecisions.length ? { classDecisions } : {}),
    ...(propertyDecisions.length ? { propertyDecisions } : {}),
    ...(subclassRemovals.length ? { subclassRemovals } : {}),
    ...(relationshipDecisions.length ? { relationshipDecisions } : {}),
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
  if (change.kind === "addPropertyChain" || change.kind === "addKey"
    || change.kind === "addClassExpression" || change.kind === "addPropertyCharacteristic" || change.kind === "addPropertyRelation"
    || change.kind === "addRestriction" || change.kind === "defineClassExpression" || change.kind === "addInverseOf") {
    assertions.push(ruleAssertion({ rule: change, statements }));
    const value = JSON.stringify({ rule: change, reason });
    assertions.push({ subject: change.iri, predicate: property, object: { kind: "literal", value } });
    return assertions;
  }
  if (change.kind === "defineAggregate") {
    const { context, name, invariants, rootIri } = change;
    const value = JSON.stringify({ context, name, invariants, reason });
    assertions.push({ subject: rootIri, predicate: property, object: { kind: "literal", value } });
    return assertions;
  }
  const subject = change.iri;
  if (change.kind === "defineObjectProperty" || change.kind === "defineDataProperty") {
    assertions.push(...propertyAssertions(change));
  }
  if (change.kind === "addClass" || change.kind === "addSubclass") {
    assertions.push({ subject, predicate: rdfType, object: { kind: "iri", value: owl + "Class" } });
  }
  if (change.kind === "addSubclass" || change.kind === "addSubclassOf") {
    assertions.push({ subject, predicate: rdfs + "subClassOf", object: { kind: "iri", value: change.parentIri } });
  }
  if (change.kind === "addDisjointWith") {
    assertions.push({ subject, predicate: owl + "disjointWith", object: { kind: "iri", value: change.otherIri } });
  }
  let value = reason;
  if (change.kind === "removeSubclassOf") {
    value = JSON.stringify({ parentIri: change.parentIri, reason });
  } else if (change.kind === "addSubclassOf") {
    value = JSON.stringify({ kind: change.kind, parentIri: change.parentIri, reason });
  } else if (change.kind === "addDisjointWith" || change.kind === "removeDisjointWith") {
    value = JSON.stringify({ kind: change.kind, otherIri: change.otherIri, reason });
  }
  assertions.push({ subject, predicate: property, object: { kind: "literal", value } });
  return assertions;
}

export function isDesignAnnotation(statement: RdfStatement) {
  return properties.has(statement.predicate) || isDeclaration(statement);
}
