import { ReadOntology, type ReadOntologyArgs } from "../../application/use-cases/read-ontology/read-ontology.js";
import { LatticeError } from "../../domain/errors.js";

export interface Project {
  readonly project: string;
  readonly dependencies: ReadOntologyArgs["dependencies"];
}

export async function readModel({ project, dependencies }: Project) {
  try {
    const result = await new ReadOntology({ query: {}, dependencies }).execute();
    if (!result.ok) return result;
    return { ok: true, value: { schemaVersion: 1, project, ...result.value } } as const;
  } catch (cause) {
    const error = cause instanceof LatticeError ? cause : new LatticeError({ code: "READ_ONTOLOGY_FAILED", cause });
    return { ok: false, error } as const;
  }
}
