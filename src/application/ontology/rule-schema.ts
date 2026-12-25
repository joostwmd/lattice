import { z } from "zod";
import { supportedDatatypes } from "../../domain/ontology/property.js";

export const iri = z.string().max(2048).regex(/^[A-Za-z][A-Za-z0-9+.-]*:[^\s<>"{}|^\x60\\\x00-\x1f\x7f]+$/u)
  .refine(value => value.isWellFormed() && URL.canParse(value) && !/%(?![\da-f]{2})/i.test(value));

const restriction = z.discriminatedUnion("kind", [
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

export const ruleSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("addInverseOf"), iri, inverseIri: iri }),
  z.strictObject({ kind: z.literal("addRestriction"), iri, propertyIri: iri, restriction, equivalent: z.boolean().optional() }),
  z.strictObject({ kind: z.literal("defineClassExpression"), iri, operator: z.enum(["unionOf", "intersectionOf"]), memberIris: z.array(iri).min(2).max(128) }),
]);
