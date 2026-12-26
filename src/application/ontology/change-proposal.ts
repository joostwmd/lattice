import { factSchema } from "./fact-mapper.js";
import { z } from "zod";
import { supportedDatatypes } from "../../domain/ontology/property.js";
import { aggregateFields, reasonSchema } from "./annotations.js";
import { iri, ruleSchema } from "./rule-schema.js";

export const revisionSchema = z.string().regex(/^[a-f0-9]{64}$/);
const step = z.discriminatedUnion("kind", [
  ...ruleSchema.options,
  ...factSchema.options,
  z.strictObject({ kind: z.literal("addIndividual"), iri, classIri: iri.optional() }),
  z.strictObject({ kind: z.literal("removeFact"), fact: factSchema }),
  z.strictObject({ kind: z.literal("removeRule"), rule: ruleSchema }),
  z.strictObject({ kind: z.literal("renameEntity"), iri, newIri: iri }),
  z.strictObject({ kind: z.literal("removeEntity"), iri }),
  z.strictObject({ kind: z.enum(["addEquivalentClass", "removeEquivalentClass"]), iri, otherIri: iri }),
  z.strictObject({ kind: z.literal("addClass"), iri }),
  z.strictObject({ kind: z.literal("defineObjectProperty"), iri, domainIri: iri, rangeIri: iri }),
  z.strictObject({ kind: z.literal("defineDataProperty"), iri, domainIri: iri, datatypeIri: z.enum(supportedDatatypes) }),
  z.strictObject({ kind: z.literal("addSubclass"), iri, parentIri: iri }),
  z.strictObject({ kind: z.literal("addSubclassOf"), iri, parentIri: iri }),
  z.strictObject({ kind: z.literal("removeSubclassOf"), iri, parentIri: iri }),
  z.strictObject({ kind: z.literal("addDisjointWith"), iri, otherIri: iri }),
  z.strictObject({ kind: z.literal("removeDisjointWith"), iri, otherIri: iri }),
  z.strictObject({ kind: z.literal("defineAggregate"), rootIri: iri, ...aggregateFields }),
]);

export type ChangeStep = Readonly<z.output<typeof step>>;
export const proposalSchema = z.strictObject({
  expectedRevision: revisionSchema,
  reason: reasonSchema,
  change: z.discriminatedUnion("kind", [
    ...ruleSchema.options,
    z.strictObject({ kind: z.literal("addClass"), iri }),
    z.strictObject({ kind: z.literal("defineObjectProperty"), iri, domainIri: iri, rangeIri: iri }),
    z.strictObject({ kind: z.literal("defineDataProperty"), iri, domainIri: iri, datatypeIri: z.enum(supportedDatatypes) }),
    z.strictObject({ kind: z.literal("addSubclass"), iri, parentIri: iri }),
    z.strictObject({ kind: z.literal("addSubclassOf"), iri, parentIri: iri }),
    z.strictObject({ kind: z.literal("removeSubclassOf"), iri, parentIri: iri }),
    z.strictObject({ kind: z.literal("addDisjointWith"), iri, otherIri: iri }),
    z.strictObject({ kind: z.literal("removeDisjointWith"), iri, otherIri: iri }),
    z.strictObject({ kind: z.literal("defineAggregate"), rootIri: iri, ...aggregateFields }),
  ]),
});

export type ChangeProposal = Readonly<z.input<typeof proposalSchema>>;
