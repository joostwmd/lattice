import { randomUUID } from "node:crypto";
import type { AppliedChange } from "../../../application/use-cases/apply-ontology-change/contract.js";
import { ValidationRunError } from "../../../application/use-cases/validate-ontology/contract.js";
import type { ValidateOntology } from "../../../application/use-cases/validate-ontology/validate-ontology.js";
import type { CanvasValidation } from "./validation-contract.js";

export class LatestValidation {
  private latest: CanvasValidation | null = null;
  private started = 0;
  private recorded = 0;

  recordSaved({ revision, report }: Pick<AppliedChange, "revision" | "report">) {
    this.recorded = ++this.started;
    this.latest = { checkId: randomUUID(), revision, state: "completed", report };
  }

  async observe({ result }: { readonly result: ReturnType<ValidateOntology["execute"]> }) {
    const sequence = ++this.started;
    const outcome = await result;
    if (sequence < this.recorded) return outcome;
    if (outcome.ok) {
      const { revision, ...report } = outcome.value;
      this.latest = { checkId: randomUUID(), revision, state: "completed", report };
    } else if (outcome.error instanceof ValidationRunError) {
      this.latest = { checkId: randomUUID(), revision: outcome.error.revision, state: "failed", error: outcome.error.toJSON() };
    } else {
      return outcome;
    }
    this.recorded = sequence;
    return outcome;
  }

  forRevision({ revision }: { readonly revision: string }) {
    return this.latest?.revision === revision ? this.latest : null;
  }
}
