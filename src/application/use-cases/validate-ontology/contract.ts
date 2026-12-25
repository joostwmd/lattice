import { LatticeError } from "../../../domain/errors.js";
import { z } from "zod";
import type { LoadError, Revision } from "../../ports/ontology-repository.js";
import type { ValidationReport, ValidatorError } from "../../ports/ontology-validator.js";

export const validateOntologyQuerySchema = z.strictObject({ expectedRevision: z.string().regex(/^[a-f0-9]{64}$/).optional() });
export type ValidateOntologyQuery = Readonly<z.input<typeof validateOntologyQuerySchema>>;
export type ValidateOntologyView = ValidationReport & { readonly revision: Revision };
export type ValidateFailure = LoadError | ValidatorError | "REVISION_CONFLICT";

export const runnerFailureCodes = [
  "VALIDATOR_TIMEOUT", "VALIDATOR_FAILED", "VALIDATOR_UNAVAILABLE",
  "INVALID_TURTLE", "UNSUPPORTED_MODEL", "IMPORTS_DISABLED", "MODEL_TOO_LARGE",
] as const satisfies readonly ValidatorError[];
type RunnerFailure = typeof runnerFailureCodes[number];

export class ValidationRunError extends LatticeError<RunnerFailure> {
  readonly revision: Revision;

  constructor({ code, revision, cause }: { readonly code: RunnerFailure; readonly revision: Revision; readonly cause: unknown }) {
    super({ code, cause });
    this.revision = revision;
  }
}
