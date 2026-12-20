import type { LatestValidation } from "./latest-validation.js";
import { ReadOntology, type ReadOntologyArgs } from "../../../application/use-cases/read-ontology/read-ontology.js";
import { LatticeError } from "../../../domain/errors.js";

const statusByReadError: Readonly<Record<string, number>> = {
  MODEL_MISSING: 404,
  INVALID_TURTLE: 422,
  INVALID_UTF8: 422,
  INVALID_DESIGN: 422,
  UNSUPPORTED_MODEL: 422,
};

export async function getModel({ project, dependencies, latestValidation }: {
  readonly project: string;
  readonly latestValidation: Pick<LatestValidation, "forRevision">;
  readonly dependencies: ReadOntologyArgs["dependencies"];
}) {
  try {
    const result = await new ReadOntology({ query: {}, dependencies }).execute();
    if (result.ok) {
      return Response.json({
        schemaVersion: 1, project, ...result.value, latestValidation: latestValidation.forRevision(result.value),
      });
    }
    return errorResponse({ error: result.error });
  } catch (cause) {
    return errorResponse({ error: cause instanceof LatticeError ? cause : new LatticeError({ code: "READ_ONTOLOGY_FAILED", cause }) });
  }
}

function errorResponse({ error }: { readonly error: LatticeError }) {
  return Response.json({ error }, { status: statusByReadError[error.code] ?? 500 });
}
