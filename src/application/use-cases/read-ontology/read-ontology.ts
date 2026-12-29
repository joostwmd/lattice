import { UseCase } from "../../execution/use-case.js";
import type { Result } from "../../execution/result.js";
import { loadProjection, type ProjectionDependencies } from "../../ontology/load-projection.js";
import {
  readOntologyQuerySchema,
  type ReadFailure,
  type ReadOntologyQuery,
  type ReadOntologyView,
} from "./contract.js";

export interface ReadOntologyArgs {
  readonly query: ReadOntologyQuery;
  readonly dependencies: ProjectionDependencies;
}

export class ReadOntology extends UseCase<
  typeof readOntologyQuerySchema, ProjectionDependencies, ReadOntologyView, ReadFailure
> {
  protected readonly unexpectedError = "READ_ONTOLOGY_FAILED";

  constructor({ query, dependencies }: ReadOntologyArgs) {
    super({ schema: readOntologyQuerySchema, input: query, dependencies });
  }

  protected async handle(_query: ReadOntologyQuery): Promise<Result<ReadOntologyView, ReadFailure>> {
    const snapshot = await loadProjection(this.dependencies);
    if (!snapshot.ok) return snapshot;
    return { ok: true, value: { ...snapshot.value, validation: "not-run" } };
  }
}
