import type { z } from "zod";
import { LatticeError } from "../../../domain/errors.js";
import type { ChangeProposal } from "../../ontology/change-proposal.js";
import type { Revision, SaveError } from "../../ports/ontology-repository.js";
import type { ValidationReport } from "../../ports/ontology-validator.js";
import { proposalSchema, revisionSchema } from "../../ontology/change-proposal.js";
import type { PreparationFailure } from "../../ontology/prepare-change.js";

export const applyOntologyChangeCommandSchema = proposalSchema.extend({
  expectedCandidateRevision: revisionSchema.optional(),
});

export type ApplyOntologyChangeCommand = Readonly<z.input<typeof applyOntologyChangeCommandSchema>>;
export interface AppliedChange {
  readonly revision: Revision;
  readonly change: ChangeProposal["change"];
  readonly reason: string;
  readonly report: ValidationReport;
}

export type ChangeFailure = SaveError | PreparationFailure | "CHANGE_REJECTED";

export class RejectedChange extends LatticeError<"CHANGE_REJECTED"> {
  constructor(private readonly rejection: { readonly report: ValidationReport }) {
    super({ code: "CHANGE_REJECTED" });
  }

  override toJSON() {
    return { ...super.toJSON(), report: this.rejection.report };
  }
}
