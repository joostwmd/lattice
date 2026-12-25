import { z } from "zod";
import { supportedDatatypes } from "../../domain/ontology/property.js";
import { aggregateFields, reasonSchema } from "./annotations.js";

const iri = z.string().max(2048).regex(/^[A-Za-z][A-Za-z0-9+.-]*:[^\s<>"{}|^\x60\\\x00-\x1f\x7f]+$/u)
  .refine(value => value.isWellFormed() && URL.canParse(value) && !/%(?![\da-f]{2})/i.test(value));

export const revisionSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const proposalSchema = z.strictObject({
  expectedRevision: revisionSchema,
  reason: reasonSchema,
  change: z.discriminatedUnion("kind", [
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
