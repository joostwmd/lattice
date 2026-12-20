import { UseCase } from "../../execution/use-case.js";
import type { Result } from "../../execution/result.js";
import type { OntologyRepository } from "../../ports/ontology-repository.js";
import type { TurtleParser } from "../../ports/turtle-parser.js";
import {
  readOntologyQuerySchema,
  type ReadFailure,
  type ReadOntologyQuery,
  type ReadOntologyView,
} from "./contract.js";
import { projectOntology } from "../../ontology/project-ontology.js";
import { LatticeError } from "../../../domain/errors.js";
import { Ontology } from "../../../domain/ontology/ontology.js";

interface ReadDependencies {
  readonly repository: OntologyRepository;
  readonly parser: TurtleParser;
}

export interface ReadOntologyArgs {
  readonly query: ReadOntologyQuery;
  readonly dependencies: ReadDependencies;
}

export class ReadOntology extends UseCase<
  typeof readOntologyQuerySchema, ReadDependencies, ReadOntologyView, ReadFailure
> {
  protected readonly unexpectedError = "READ_ONTOLOGY_FAILED";

  constructor({ query, dependencies }: ReadOntologyArgs) {
    super({ schema: readOntologyQuerySchema, input: query, dependencies });
  }

  protected async handle(_query: ReadOntologyQuery): Promise<Result<ReadOntologyView, ReadFailure>> {
    const { repository, parser } = this.dependencies;
    const snapshot = await repository.load();
    if (!snapshot.ok) return snapshot;

    const parsed = parser.parse({ document: snapshot.value.document });
    if (!parsed.ok) return parsed;

    try {
      const view = projectOntology({ statements: parsed.value });
      Ontology.reconstitute(view.projection);
      return { ok: true, value: { ...view, revision: snapshot.value.revision, validation: "not-run" } };
    } catch (cause) {
      if (!(cause instanceof LatticeError)) throw cause;
      return { ok: false, error: new LatticeError({ code: "INVALID_DESIGN", cause }) };
    }
  }
}
