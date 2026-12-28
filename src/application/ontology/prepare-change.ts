import { LatticeError, type LatticeErrorCode } from "../../domain/errors.js";
import { Ontology } from "../../domain/ontology/ontology.js";
import { projectOntology } from "./project-ontology.js";
import { planEdit } from "./plan-edit.js";
import type { Result } from "../execution/result.js";
import type { LoadError, OntologyRepository, OntologySnapshot } from "../ports/ontology-repository.js";
import { maxValidationBytes, type OntologyValidator, type ValidationReport, type ValidatorError } from "../ports/ontology-validator.js";
import type { Assertion, Removal, Rename, ParseError, TurtleParser, TurtleWriter } from "../ports/turtle-parser.js";
import { owl } from "./rdf-vocabulary.js";
import type { ChangeProposal } from "./change-proposal.js";

export interface PreparationDependencies {
  readonly repository: OntologyRepository;
  readonly parser: TurtleParser;
  readonly writer: TurtleWriter;
  readonly validator: OntologyValidator;
}

const editErrors = [
  "UNKNOWN_DOMAIN_EVENT", "UNKNOWN_COMMAND", "UNKNOWN_BEHAVIOR", "DUPLICATE_BEHAVIOR",
  "EVENT_OWNER_MISMATCH", "DUPLICATE_REACTION", "NO_LEGACY_DESIGN",
  "DUPLICATE_CONTEXT", "UNKNOWN_CONTEXT", "UNKNOWN_AGGREGATE", "OWNERSHIP_CONFLICT", "INVALID_AGGREGATE_REFERENCE",
  "UNKNOWN_INDIVIDUAL", "NOT_ASSERTED", "ENTITY_REFERENCED", "UNKNOWN_ENTITY", "FACT_ALREADY_ASSERTED",
  "INVALID_PROPERTY_RULE", "UNKNOWN_PROPERTY", "INVALID_INVERSE", "INVALID_EXPRESSION", "INVALID_RESTRICTION", "RULE_ALREADY_ASSERTED",
  "IRI_IN_USE", "UNKNOWN_CLASS", "UNSUPPORTED_DATATYPE", "DUPLICATE_AGGREGATE", "INVALID_DESIGN", "UNSUPPORTED_EDIT", "SAME_CLASS",
  "SUBCLASS_ALREADY_ASSERTED", "SUBCLASS_NOT_ASSERTED", "DISJOINT_ALREADY_ASSERTED", "DISJOINT_NOT_ASSERTED",
] as const satisfies readonly LatticeErrorCode[];

export type PreparationFailure = LoadError | ParseError | ValidatorError | "REVISION_CONFLICT" | "PREVIEW_MISMATCH"
  | typeof editErrors[number];

export interface AssertionDiff {
  readonly added: readonly Assertion[];
  readonly removed: readonly Removal[];
  readonly renamed?: readonly Rename[];
}

interface Candidate extends OntologySnapshot {
  readonly diff: AssertionDiff;
  readonly report: ValidationReport;
  readonly canApply: boolean;
}

export async function prepareChange({ proposal, dependencies }: {
  readonly proposal: ChangeProposal & { readonly expectedCandidateRevision?: string | undefined };
  readonly dependencies: PreparationDependencies;
}): Promise<Result<Candidate, PreparationFailure>> {
  const { expectedRevision, change, reason, expectedCandidateRevision } = proposal;
  const { repository, parser, writer, validator } = dependencies;
  const loaded = await repository.load({ maxBytes: maxValidationBytes });
  if (!loaded.ok) return loaded;
  const { revision } = loaded.value;
  if (revision !== expectedRevision) return { ok: false, error: new LatticeError({ code: "REVISION_CONFLICT" }) };

  const added: Assertion[] = [];
  const removed: Removal[] = [];
  const renamed: Rename[] = [];
  let candidate = loaded.value;
  // Each step sees earlier assertions. Only the final snapshot goes to HermiT and the repository.
  try {
    for (const step of change.kind === "batch" ? change.changes : [change]) {
      const parsed = parser.parse({ document: candidate.document });
      if (!parsed.ok) return parsed;
      if (parsed.value.some(s => s.predicate === owl + "imports")) {
        return { ok: false, error: new LatticeError({ code: "IMPORTS_DISABLED" }) };
      }
      const edit = planEdit({ statements: parsed.value, change: step, reason });
      const edited = writer.edit({ document: candidate.document, ...edit });
      if (!edited.ok) return edited;
      candidate = edited.value;
      if (new TextEncoder().encode(candidate.document).length > maxValidationBytes) {
        return { ok: false, error: new LatticeError({ code: "MODEL_TOO_LARGE" }) };
      }
      added.push(...edit.added);
      removed.push(...edit.removed);
      if (edit.rename) renamed.push(edit.rename);
    }
    // Check explicit references on the final bytes before OWL's open-world reasoning.
    const final = parser.parse({ document: candidate.document });
    if (!final.ok) return final;
    Ontology.reconstitute(projectOntology({ statements: final.value }).projection);
  } catch (error) {
    if (!(error instanceof LatticeError)) throw error;
    const code = editErrors.find(candidate => candidate === error.code);
    if (!code) throw error;
    return { ok: false, error: new LatticeError({ code, cause: error }) };
  }

  if (expectedCandidateRevision && candidate.revision !== expectedCandidateRevision) {
    return { ok: false, error: new LatticeError({ code: "PREVIEW_MISMATCH" }) };
  }
  const checked = await validator.check({ document: candidate.document });
  if (!checked.ok) return checked;
  const report = checked.value;
  const diff = { added, removed, ...(renamed.length ? { renamed } : {}) };
  return { ok: true, value: { ...candidate, diff, report, canApply: report.classSatisfiability === "passed" } };
}
