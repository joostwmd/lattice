import type { Result } from "../execution/result.js";
import type { Revision } from "./ontology-repository.js";
import type { ValidationReport } from "./ontology-validator.js";

export interface CachedValidation {
  readonly revision: Revision;
  readonly report: ValidationReport;
}

// For displaying the last completed check only. Changes still validate their exact candidate.
export interface ValidationCache {
  load(input: { readonly revision: Revision }): Promise<Result<ValidationReport | null, "CACHE_UNAVAILABLE">>;
  save(input: CachedValidation): Promise<Result<void, "CACHE_UNAVAILABLE">>;
}
