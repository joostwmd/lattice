import type { z } from "zod";
import type { ChangeProposal } from "../../ontology/change-proposal.js";
import { proposalSchema } from "../../ontology/change-proposal.js";
import type { AssertionDiff } from "../../ontology/prepare-change.js";
import type { Revision } from "../../ports/ontology-repository.js";
import type { ValidationReport } from "../../ports/ontology-validator.js";

export const previewOntologyChangeQuerySchema = proposalSchema;
export type PreviewOntologyChangeQuery = Readonly<z.input<typeof previewOntologyChangeQuerySchema>>;

export interface ChangePreview {
  readonly baseRevision: Revision;
  readonly candidateRevision: Revision;
  readonly change: ChangeProposal["change"];
  readonly reason: string;
  readonly diff: AssertionDiff;
  readonly canApply: boolean;
  readonly report: ValidationReport;
}
