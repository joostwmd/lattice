import { z } from "zod";
import type { OntologyState } from "../../../domain/ontology/ontology.js";
import type { Result } from "../../execution/result.js";
import type { Revision } from "../../ports/ontology-repository.js";
import type { ProjectionFailure } from "../../ontology/load-projection.js";

/** Project scope comes from the repository injected at startup. */
export const readOntologyQuerySchema = z.strictObject({});
export type ReadOntologyQuery = Readonly<z.input<typeof readOntologyQuerySchema>>;

export type OntologyProjection = OntologyState;

export interface ReadOntologyView {
  readonly revision: Revision;
  readonly projection: OntologyProjection;
  readonly coverageWarnings: readonly string[];
  readonly validation: "not-run";
}

export type ReadFailure = ProjectionFailure;
export type ReadOntologyResult = Result<ReadOntologyView, ReadFailure | "INVALID_USE_CASE_INPUT">;
