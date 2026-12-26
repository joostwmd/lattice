import type { ValidationCache } from "../../application/ports/validation-cache.js";
import type { OntologyRevisionSource } from "../../application/ports/ontology-repository.js";
import type { LatestValidation } from "../api/canvas/latest-validation.js";
import type { ValidateOntology } from "../../application/use-cases/validate-ontology/validate-ontology.js";

interface WatchOptions {
  readonly revisionSource: OntologyRevisionSource;
  readonly latestValidation: LatestValidation;
  readonly check: (input: { readonly expectedRevision: string }) => ReturnType<ValidateOntology["execute"]>;
  readonly cache?: ValidationCache | undefined;
  readonly intervalMs: number;
}

// One poll at a time. While HermiT runs, edits coalesce to the latest file on disk.
export class AutomaticValidation {
  private timer?: ReturnType<typeof setTimeout>;
  private active?: Promise<void>;
  private stopped = false;
  private foreground = 0;

  constructor(private readonly options: WatchOptions) {}

  start() {
    this.active = this.poll();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  // Keep the background check from claiming the single Java slot during MCP work.
  async foregroundCheck<T>({ run }: { readonly run: () => Promise<T> }): Promise<T> {
    this.foreground++;
    try {
      await this.active;
      return await run();
    } finally {
      this.foreground--;
    }
  }

  private async poll() {
    const { revisionSource, latestValidation, check, intervalMs } = this.options;
    try {
      if (this.foreground) return;
      const current = await revisionSource.currentRevision();
      if (!current.ok || this.stopped || this.foreground) return;
      const revision = current.value;
      if (latestValidation.forRevision({ revision })) return;
      const cached = await this.options.cache?.load({ revision });
      if (this.stopped || this.foreground) return;
      if (cached?.ok && cached.value) {
        latestValidation.restore({ revision, report: cached.value });
        return;
      }
      await latestValidation.observe({ revision, result: check({ expectedRevision: revision }) });
    } catch {
      console.error("Automatic ontology validation failed.");
    } finally {
      if (!this.stopped) this.timer = setTimeout(() => this.start(), intervalMs);
    }
  }
}
