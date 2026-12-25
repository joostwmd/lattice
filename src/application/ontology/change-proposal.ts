import { z } from "zod";
import { supportedDatatypes } from "../../domain/ontology/property.js";
import { aggregateFields, reasonSchema } from "./annotations.js";
import { iri, ruleSchema } from "./rule-schema.js";

export const revisionSchema = z.string().regex(/^[a-f0-9]{64}$/);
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
