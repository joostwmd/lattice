import { traceScenario } from "../../../domain/design/trace-scenario.js";
import { LatticeError } from "../../../domain/errors.js";
import type { Result } from "../../execution/result.js";
import { UseCase } from "../../execution/use-case.js";
import { loadProjection, type ProjectionDependencies } from "../../ontology/load-projection.js";
import { traceScenarioQuerySchema, type TraceFailure, type TraceScenarioQuery, type TraceScenarioView } from "./contract.js";

export class TraceScenario extends UseCase<
  typeof traceScenarioQuerySchema, ProjectionDependencies, TraceScenarioView, TraceFailure
> {
  protected readonly unexpectedError = "TRACE_SCENARIO_FAILED";

  constructor({ query, dependencies }: { readonly query: TraceScenarioQuery; readonly dependencies: ProjectionDependencies }) {
    super({ schema: traceScenarioQuerySchema, input: query, dependencies });
  }

  protected async handle({ commandIri, expectedRevision }: TraceScenarioQuery): Promise<Result<TraceScenarioView, TraceFailure>> {
    const snapshot = await loadProjection(this.dependencies);
    if (!snapshot.ok) return snapshot;
    const { projection, revision } = snapshot.value;
    if (expectedRevision && revision !== expectedRevision) {
      return { ok: false, error: new LatticeError({ code: "REVISION_CONFLICT" }) };
    }
    try {
      const steps = traceScenario({ behavior: projection, commandIri });
      return { ok: true, value: { revision, commandIri, steps } };
    } catch (error) {
      if (!(error instanceof LatticeError) || error.code !== "UNKNOWN_COMMAND") throw error;
      return { ok: false, error: new LatticeError({ code: "UNKNOWN_COMMAND", cause: error }) };
    }
  }
}
