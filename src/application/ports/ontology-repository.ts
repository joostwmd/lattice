import type { Result } from "../execution/result.js";

/** Lowercase hexadecimal SHA-256 digest of the original file bytes. */
export type Revision = string;

export interface OntologySnapshot {
  readonly revision: Revision;
  readonly document: string;
}

export type LoadError = "MODEL_MISSING" | "INVALID_UTF8" | "MODEL_READ_FAILED";

export interface OntologyRepository {
  load(): Promise<Result<OntologySnapshot, LoadError>>;
}
