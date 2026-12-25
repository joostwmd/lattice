import { randomUUID } from "node:crypto";
import type { AppliedChange } from "../../../application/use-cases/apply-ontology-change/contract.js";
import { ValidationRunError } from "../../../application/use-cases/validate-ontology/contract.js";
import type { ValidateOntology } from "../../../application/use-cases/validate-ontology/validate-ontology.js";
import type { CanvasValidation } from "./validation-contract.js";

export class LatestValidation {
  private latest: CanvasValidation | null = null;
  private pending: CanvasValidation | null = null;
  private started = 0;
  private recorded = 0;

  recordSaved({ revision, report }: Pick<AppliedChange, "revision" | "report">) {
    this.recorded = ++this.started;
    this.latest = { checkId: randomUUID(), revision, state: "completed", report };
  }

  async observe({ revision, result }: { readonly revision?: string; readonly result: ReturnType<ValidateOntology["execute"]> }) {
    const sequence = ++this.started;
    const pending = revision ? { checkId: randomUUID(), revision, state: "validating" as const } : null;
    if (pending) this.pending = pending;
    const outcome = await result.finally(() => {
      if (this.pending === pending) this.pending = null;
    });
    if (sequence < this.recorded) return outcome;
    if (outcome.ok) {
      const { revision, ...report } = outcome.value;
      this.latest = { checkId: randomUUID(), revision, state: "completed", report };
    } else if (outcome.error instanceof ValidationRunError) {
      this.latest = { checkId: randomUUID(), revision: outcome.error.revision, state: "failed", error: outcome.error.toJSON() };
    } else if (revision && outcome.error.code === "MODEL_TOO_LARGE") {
      this.latest = { checkId: randomUUID(), revision, state: "failed", error: { code: outcome.error.code, message: outcome.error.message } };
    } else {
      return outcome;
    }
    this.recorded = sequence;
    return outcome;
  }

  forRevision({ revision }: { readonly revision: string }) {
    if (this.pending?.revision === revision) return this.pending;
    return this.latest?.revision === revision ? this.latest : null;
  }
}
