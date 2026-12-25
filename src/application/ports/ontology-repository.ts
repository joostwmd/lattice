import type { Result } from "../execution/result.js";

/** Lowercase hexadecimal SHA-256 digest of the original file bytes. */
export type Revision = string;

export interface OntologySnapshot {
  readonly revision: Revision;
  readonly document: string;
}

export type LoadError = "MODEL_MISSING" | "INVALID_UTF8" | "MODEL_READ_FAILED" | "MODEL_TOO_LARGE";

export interface OntologyRepository {
  load(input?: { readonly maxBytes: number }): Promise<Result<OntologySnapshot, LoadError>>;
}

export interface OntologyRevisionSource {
  currentRevision(): Promise<Result<Revision, LoadError>>;
}

export type SaveError = LoadError | "REVISION_CONFLICT" | "MODEL_LOCKED" | "SAVE_FAILED";

export interface OntologyStore extends OntologyRepository {
  saveIfCurrent(input: {
    readonly document: string;
    readonly expectedRevision: Revision;
  }): Promise<Result<Revision, SaveError>>;
}
