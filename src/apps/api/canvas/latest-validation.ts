import type { ValidationCache } from "../../../application/ports/validation-cache.js";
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

  private writes = Promise.resolve();

  constructor(private readonly options: { readonly cache?: ValidationCache | undefined } = {}) {}

  restore({ revision, report }: Pick<AppliedChange, "revision" | "report">) {
    this.recorded = ++this.started;
    this.latest = { checkId: randomUUID(), revision, state: "completed", report };
  }

  async recordSaved(input: Pick<AppliedChange, "revision" | "report">) {
    this.restore(input);
    await this.persist(input);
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
    if (this.latest.state === "completed") await this.persist(this.latest);
    return outcome;
  }

  private persist({ revision, report }: Pick<AppliedChange, "revision" | "report">) {
    const cache = this.options.cache;
    if (!cache) return;
    this.writes = this.writes.then(async () => {
      const result = await cache.save({ revision, report });
      if (!result.ok) console.error(result.error.message);
    }).catch(() => console.error("Could not save the validation cache."));
    return this.writes;
  }

  forRevision({ revision }: { readonly revision: string }) {
    if (this.pending?.revision === revision) return this.pending;
    return this.latest?.revision === revision ? this.latest : null;
  }
}
