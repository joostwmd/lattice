import { LatticeError } from "../../../domain/errors.js";
import type { Result } from "../../execution/result.js";
import { UseCase } from "../../execution/use-case.js";
import type { OntologyRepository } from "../../ports/ontology-repository.js";
import { maxValidationBytes, type OntologyValidator } from "../../ports/ontology-validator.js";
import { ValidationRunError, validateOntologyQuerySchema, type ValidateFailure, type ValidateOntologyQuery, type ValidateOntologyView } from "./contract.js";

interface Dependencies {
  readonly repository: OntologyRepository;
  readonly validator: OntologyValidator;
}

export class ValidateOntology extends UseCase<typeof validateOntologyQuerySchema, Dependencies, ValidateOntologyView, ValidateFailure> {
  protected readonly unexpectedError = "VALIDATE_ONTOLOGY_FAILED";

  constructor({ query, dependencies }: { readonly query: ValidateOntologyQuery; readonly dependencies: Dependencies }) {
    super({ schema: validateOntologyQuerySchema, input: query, dependencies });
  }

  protected async handle({ expectedRevision }: ValidateOntologyQuery): Promise<Result<ValidateOntologyView, ValidateFailure>> {
    const snapshot = await this.dependencies.repository.load({ maxBytes: maxValidationBytes });
    if (!snapshot.ok) return snapshot;
    const { document, revision } = snapshot.value;
    if (expectedRevision !== undefined && expectedRevision !== revision) {
      return { ok: false, error: new LatticeError({ code: "REVISION_CONFLICT" }) };
    }
    let report;
    try {
      report = await this.dependencies.validator.check({ document });
    } catch (cause) {
      return { ok: false, error: new ValidationRunError({ code: "VALIDATOR_FAILED", revision, cause }) };
    }
    if (!report.ok) {
      const { code } = report.error;
      if (code !== "VALIDATOR_BUSY") {
        return { ok: false, error: new ValidationRunError({ code, revision, cause: report.error }) };
      }
      return report;
    }
    return { ok: true, value: { ...report.value, revision } };
  }
}
