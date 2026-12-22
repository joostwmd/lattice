import { z } from "zod";
import { LatticeError } from "../../../domain/errors.js";
import type { OntologyChange } from "../../../domain/ontology/ontology.js";
import type { Revision, SaveError } from "../../ports/ontology-repository.js";
import type { ValidationReport, ValidatorError } from "../../ports/ontology-validator.js";
import type { ParseError } from "../../ports/turtle-parser.js";
import { aggregateFields, reasonSchema } from "../../ontology/annotations.js";

const iri = z.string().max(2048).regex(/^[A-Za-z][A-Za-z0-9+.-]*:[^\s<>"{}|^\x60\\\x00-\x1f\x7f]+$/u)
  .refine(value => value.isWellFormed() && URL.canParse(value) && !/%(?![\da-f]{2})/i.test(value));

export const applyOntologyChangeCommandSchema = z.strictObject({
  expectedRevision: z.string().regex(/^[a-f0-9]{64}$/),
  reason: reasonSchema,
  change: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("addSubclass"), iri, parentIri: iri }),
    z.strictObject({ kind: z.literal("defineAggregate"), rootIri: iri, ...aggregateFields }),
  ]),
});

export type ApplyOntologyChangeCommand = Readonly<z.input<typeof applyOntologyChangeCommandSchema>>;
export interface AppliedChange {
  readonly revision: Revision;
  readonly change: OntologyChange;
  readonly reason: string;
  readonly report: ValidationReport;
}

export type ChangeFailure = SaveError | ParseError | ValidatorError | "IRI_IN_USE" | "UNKNOWN_CLASS"
  | "DUPLICATE_AGGREGATE" | "INVALID_DESIGN" | "UNSUPPORTED_EDIT" | "CHANGE_REJECTED";

export class RejectedChange extends LatticeError<"CHANGE_REJECTED"> {
  constructor(private readonly rejection: { readonly report: ValidationReport }) {
    super({ code: "CHANGE_REJECTED" });
  }

  override toJSON() {
    return { ...super.toJSON(), report: this.rejection.report };
  }
}
