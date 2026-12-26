import { characteristics, relations, type Expression } from "../../domain/ontology/rule.js";
import { z } from "zod";
import { supportedDatatypes } from "../../domain/ontology/property.js";

export const iri = z.string().max(2048).regex(/^[A-Za-z][A-Za-z0-9+.-]*:[^\s<>"{}|^\x60\\\x00-\x1f\x7f]+$/u)
  .refine(value => value.isWellFormed() && URL.canParse(value) && !/%(?![\da-f]{2})/i.test(value));

const restriction = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("hasSelf") }),
  z.strictObject({ kind: z.enum(["min", "max", "exact"]), count: z.int().min(0).max(2147483647), targetIri: iri.optional() }),
  z.strictObject({ kind: z.enum(["someValuesFrom", "allValuesFrom"]), targetIri: iri }),
  z.strictObject({
    kind: z.literal("hasValue"),
    value: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("iri"), value: iri }),
      z.strictObject({ kind: z.literal("literal"), value: z.string().max(2048).refine(s => s.isWellFormed()), datatypeIri: z.enum(supportedDatatypes) }),
    ]),
  }),
]);

const expression: z.ZodType<Expression, Expression> = z.lazy(() => z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("class"), iri }),
  z.strictObject({ kind: z.literal("oneOf"), individualIris: z.array(iri).min(1).max(128) }),
  z.strictObject({ kind: z.literal("restriction"), propertyIri: iri, restriction }),
  z.strictObject({ kind: z.literal("complementOf"), operand: expression }),
  z.strictObject({ kind: z.enum(["unionOf", "intersectionOf"]), members: z.array(expression).min(2).max(128) }),
]));

export const ruleSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("addPropertyChain"), iri, propertyIris: z.array(iri).min(2).max(128) }),
  z.strictObject({ kind: z.literal("addKey"), iri, propertyIris: z.array(iri).min(1).max(128) }),
  z.strictObject({ kind: z.literal("addPropertyCharacteristic"), iri, characteristic: z.enum(characteristics) }),
  z.strictObject({ kind: z.literal("addPropertyRelation"), iri, relation: z.enum(relations), otherIri: iri }),
  z.strictObject({ kind: z.literal("addClassExpression"), iri, expression, equivalent: z.boolean().optional() }),
  z.strictObject({ kind: z.literal("addInverseOf"), iri, inverseIri: iri }),
  z.strictObject({ kind: z.literal("addRestriction"), iri, propertyIri: iri, restriction, equivalent: z.boolean().optional() }),
  z.strictObject({ kind: z.literal("defineClassExpression"), iri, operator: z.enum(["unionOf", "intersectionOf"]), memberIris: z.array(iri).min(2).max(128) }),
]);
