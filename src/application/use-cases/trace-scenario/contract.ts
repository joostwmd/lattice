import { z } from "zod";
import type { ScenarioStep } from "../../../domain/design/trace-scenario.js";
import type { Result } from "../../execution/result.js";
import type { ProjectionFailure } from "../../ontology/load-projection.js";
import { iri } from "../../ontology/rule-schema.js";
import type { Revision } from "../../ports/ontology-repository.js";

export const traceScenarioQuerySchema = z.strictObject({
  commandIri: iri,
  expectedRevision: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});

export type TraceScenarioQuery = Readonly<z.input<typeof traceScenarioQuerySchema>>;
export interface TraceScenarioView {
  readonly revision: Revision;
  readonly commandIri: string;
  readonly steps: readonly ScenarioStep[];
}
export type TraceFailure = ProjectionFailure | "UNKNOWN_COMMAND" | "REVISION_CONFLICT";
export type TraceScenarioResult = Result<TraceScenarioView, TraceFailure | "INVALID_USE_CASE_INPUT">;
