import type { Result } from "../../execution/result.js";
import { UseCase } from "../../execution/use-case.js";
import { prepareChange, type PreparationDependencies } from "../../ontology/prepare-change.js";
import type { OntologyStore } from "../../ports/ontology-repository.js";
import {
  applyOntologyChangeCommandSchema, RejectedChange,
  type AppliedChange, type ApplyOntologyChangeCommand, type ChangeFailure,
} from "./contract.js";

interface Dependencies extends PreparationDependencies {
  readonly repository: OntologyStore;
}

export class ApplyOntologyChange extends UseCase<
  typeof applyOntologyChangeCommandSchema, Dependencies, AppliedChange, ChangeFailure
> {
  protected readonly unexpectedError = "APPLY_ONTOLOGY_CHANGE_FAILED";

  constructor({ command, dependencies }: { readonly command: ApplyOntologyChangeCommand; readonly dependencies: Dependencies }) {
    super({ input: command, schema: applyOntologyChangeCommandSchema, dependencies });
  }

  protected async handle(command: ApplyOntologyChangeCommand): Promise<Result<AppliedChange, ChangeFailure>> {
    const candidate = await prepareChange({ proposal: command, dependencies: this.dependencies });
    if (!candidate.ok) return candidate;
    const { document, report, canApply } = candidate.value;
    if (!canApply) return { ok: false, error: new RejectedChange({ report }) };

    const { expectedRevision, change, reason } = command;
    const saved = await this.dependencies.repository.saveIfCurrent({ document, expectedRevision });
    if (!saved.ok) return saved;
    return { ok: true, value: { revision: saved.value, change, reason, report } };
  }
}
