import { factSchema } from "../../../application/ontology/fact-mapper.js";
import { ruleSchema } from "../../../application/ontology/rule-schema.js";
import { canvasValidationSchema, type CanvasValidation } from "../../api/canvas/validation-contract.js";
import { z } from "zod";
import { supportedDatatypes } from "../../../domain/ontology/property.js";
import { aggregateSchema, contextSchema, commandSchema, eventSchema, reactionSchema } from "../../../application/design/design-schema.js";
import { ruleDecisionSchema, decisionSchema, relationshipDecisionSchema, removalSchema } from "../../../application/ontology/annotations.js";
import type { ReadOntologyView } from "../../../application/use-cases/read-ontology/contract.js";

export interface Model extends ReadOntologyView {
  readonly schemaVersion: 1;
  readonly project: string;
  readonly latestValidation: CanvasValidation | null;
}

const modelSchema = z.object({
  schemaVersion: z.literal(1),
  project: z.string(),
  revision: z.string(),
  projection: z.object({
    classes: z.array(z.string()),
    subclassEdges: z.array(z.object({ child: z.string(), parent: z.string() })),
    disjointPairs: z.array(z.tuple([z.string(), z.string()])),
    objectProperties: z.array(z.object({ iri: z.string(), domainIri: z.string(), rangeIri: z.string() })).optional(),
    dataProperties: z.array(z.object({ iri: z.string(), domainIri: z.string(), datatypeIri: z.enum(supportedDatatypes) })).optional(),
    individuals: z.array(z.string()).optional(),
    facts: z.array(factSchema).optional(),
    rules: z.array(ruleSchema).optional(),
    ruleDecisions: z.array(ruleDecisionSchema).optional(),
    equivalentPairs: z.array(z.tuple([z.string(), z.string()])).optional(),
    propertyDecisions: z.array(decisionSchema).optional(),
    aggregates: z.array(aggregateSchema).optional(),
    contexts: z.array(contextSchema).optional(),
    commands: z.array(commandSchema).optional(),
    events: z.array(eventSchema).optional(),
    reactions: z.array(reactionSchema).optional(),
    classDecisions: z.array(decisionSchema).optional(),
    subclassRemovals: z.array(removalSchema).optional(),
    relationshipDecisions: z.array(relationshipDecisionSchema).optional(),
  }),
  coverageWarnings: z.array(z.string()),
  validation: z.literal("not-run"),
  latestValidation: canvasValidationSchema.nullable(),
}) satisfies z.ZodType<Model>;

const failureSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

export type ModelResponse =
  | { readonly state: "error"; readonly code: string; readonly message: string }
  | { readonly state: "ready"; readonly model: Model };

export async function fetchModel({ signal }: { readonly signal: AbortSignal }): Promise<ModelResponse> {
  const response = await fetch("/api/model", { cache: "no-store", credentials: "omit", signal });
  const json: unknown = await response.json();
  if (!response.ok) {
    const failure = failureSchema.safeParse(json);
    return {
      state: "error",
      code: failure.success ? failure.data.error.code : `HTTP_${response.status}`,
      message: failure.success ? failure.data.error.message : "The server could not read this model.",
    };
  }
  const parsed = modelSchema.safeParse(json);
  if (!parsed.success || (parsed.data.latestValidation && parsed.data.latestValidation.revision !== parsed.data.revision)) {
    return { state: "error", code: "INVALID_RESPONSE", message: "The server returned an unrecognized model format." };
  }
  return { state: "ready", model: parsed.data };
}
