import { LatticeError } from "../../domain/errors.js";
import { Ontology } from "../../domain/ontology/ontology.js";
import type { Result } from "../execution/result.js";
import type { LoadError, OntologyRepository, Revision } from "../ports/ontology-repository.js";
import type { ParseError, TurtleParser } from "../ports/turtle-parser.js";
import { projectOntology } from "./project-ontology.js";

export interface ProjectionDependencies {
  readonly repository: OntologyRepository;
  readonly parser: TurtleParser;
}

type Snapshot = ReturnType<typeof projectOntology> & { readonly revision: Revision };
export type ProjectionFailure = LoadError | ParseError | "INVALID_DESIGN";

export async function loadProjection({ repository, parser }: ProjectionDependencies): Promise<Result<Snapshot, ProjectionFailure>> {
  const snapshot = await repository.load();
  if (!snapshot.ok) return snapshot;
  const parsed = parser.parse({ document: snapshot.value.document });
  if (!parsed.ok) return parsed;
  try {
    const view = projectOntology({ statements: parsed.value });
    Ontology.reconstitute(view.projection);
    return { ok: true, value: { ...view, revision: snapshot.value.revision } };
  } catch (cause) {
    if (!(cause instanceof LatticeError)) throw cause;
    return { ok: false, error: new LatticeError({ code: "INVALID_DESIGN", cause }) };
  }
}
