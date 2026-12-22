import type { Result } from "../../execution/result.js";
import { UseCase } from "../../execution/use-case.js";
import { prepareChange, type PreparationDependencies, type PreparationFailure } from "../../ontology/prepare-change.js";
import { previewOntologyChangeQuerySchema, type ChangePreview, type PreviewOntologyChangeQuery } from "./contract.js";

export class PreviewOntologyChange extends UseCase<
  typeof previewOntologyChangeQuerySchema, PreparationDependencies, ChangePreview, PreparationFailure
> {
  protected readonly unexpectedError = "PREVIEW_ONTOLOGY_CHANGE_FAILED";

  constructor({ query, dependencies }: {
    readonly query: PreviewOntologyChangeQuery;
    readonly dependencies: PreparationDependencies;
  }) {
    super({ input: query, schema: previewOntologyChangeQuerySchema, dependencies });
  }

  protected async handle(query: PreviewOntologyChangeQuery): Promise<Result<ChangePreview, PreparationFailure>> {
    const candidate = await prepareChange({ proposal: query, dependencies: this.dependencies });
    if (!candidate.ok) return candidate;
    const { revision, diff, canApply, report } = candidate.value;
    const { expectedRevision, change, reason } = query;
    return { ok: true, value: {
      baseRevision: expectedRevision, candidateRevision: revision, change, reason, diff, canApply, report,
    } };
  }
}
