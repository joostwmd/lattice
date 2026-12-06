import { z } from "zod";
import type { AssertedRelationships } from "../../../domain/ontology/asserted-relationships.js";
import type { ConceptIri } from "../../../domain/ontology/concept-iri.js";
import type { Result } from "../../execution/result.js";
import type { LoadError, Revision } from "../../ports/ontology-repository.js";
import type { ParseError } from "../../ports/turtle-parser.js";

/** Project scope comes from the repository injected at startup. */
export const readOntologyQuerySchema = z.strictObject({});
export type ReadOntologyQuery = Readonly<z.input<typeof readOntologyQuerySchema>>;

export interface OntologyProjection extends AssertedRelationships {
  readonly classes: readonly ConceptIri[];
}

export interface ReadOntologyView {
  readonly revision: Revision;
  readonly projection: OntologyProjection;
  readonly coverageWarnings: readonly string[];
  readonly validation: "not-run";
}

export type ReadFailure = LoadError | ParseError;
export type ReadOntologyResult = Result<ReadOntologyView, ReadFailure | "INVALID_USE_CASE_INPUT">;
