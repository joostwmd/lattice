import { LatticeError, type LatticeErrorCode } from "../../domain/errors.js";
import { Ontology } from "../../domain/ontology/ontology.js";
import type { Result } from "../execution/result.js";
import type { LoadError, OntologyRepository, OntologySnapshot } from "../ports/ontology-repository.js";
import { maxValidationBytes, type OntologyValidator, type ValidationReport, type ValidatorError } from "../ports/ontology-validator.js";
import type { Assertion, NamedAssertion, ParseError, RdfStatement, TurtleParser, TurtleWriter } from "../ports/turtle-parser.js";
import { changeAssertions } from "./annotations.js";
import { xsd } from "../../domain/ontology/property.js";
import { owl, rdf, rdfs } from "./rdf-vocabulary.js";
import type { ChangeProposal } from "./change-proposal.js";
import { projectOntology } from "./project-ontology.js";

export interface PreparationDependencies {
  readonly repository: OntologyRepository;
  readonly parser: TurtleParser;
  readonly writer: TurtleWriter;
  readonly validator: OntologyValidator;
}

const editErrors = [
  "INVALID_PROPERTY_RULE", "UNKNOWN_PROPERTY", "INVALID_INVERSE", "INVALID_EXPRESSION", "INVALID_RESTRICTION", "RULE_ALREADY_ASSERTED",
  "IRI_IN_USE", "UNKNOWN_CLASS", "UNSUPPORTED_DATATYPE", "DUPLICATE_AGGREGATE", "INVALID_DESIGN", "UNSUPPORTED_EDIT", "SAME_CLASS",
  "SUBCLASS_ALREADY_ASSERTED", "SUBCLASS_NOT_ASSERTED", "DISJOINT_ALREADY_ASSERTED", "DISJOINT_NOT_ASSERTED",
] as const satisfies readonly LatticeErrorCode[];

export type PreparationFailure = LoadError | ParseError | ValidatorError | "REVISION_CONFLICT" | "PREVIEW_MISMATCH"
  | typeof editErrors[number];

export interface AssertionDiff {
  readonly added: readonly Assertion[];
  readonly removed: readonly NamedAssertion[];
}

interface Candidate extends OntologySnapshot {
  readonly diff: AssertionDiff;
  readonly report: ValidationReport;
  readonly canApply: boolean;
}

const reservedNamespaces = [
  "urn:lattice:", owl, rdfs, rdf, xsd,
];

function checkNewIri({ iri, statements }: { readonly iri: string; readonly statements: readonly RdfStatement[] }) {
  const inUse = statements.some(({ subject, predicate, object }) =>
    (subject.kind === "iri" && subject.value === iri) || predicate === iri
    || (object.kind === "iri" && object.value === iri) || (object.kind === "literal" && object.datatype === iri));
  if (inUse || reservedNamespaces.some(namespace => iri.startsWith(namespace))) {
    throw new LatticeError({ code: "IRI_IN_USE" });
  }
}

function assertionsToRemove({ statements, change }: {
  readonly statements: readonly RdfStatement[];
  readonly change: ChangeProposal["change"];
}): NamedAssertion[] {
  if (change.kind !== "removeSubclassOf" && change.kind !== "removeDisjointWith") return [];
  const symmetric = change.kind === "removeDisjointWith";
  const property = symmetric ? owl + "disjointWith" : rdfs + "subClassOf";
  const target = symmetric ? change.otherIri : change.parentIri;
  // One disjoint pair can be written in either or both directions. Each
  // distinct triple appears once in the diff, even when repeated in Turtle.
  const removed = new Map<string, NamedAssertion>();
  const remaining = statements.filter(({ subject, predicate, object }) => {
    if (subject.kind !== "iri" || object.kind !== "iri" || predicate !== property) return true;
    const forward = subject.value === change.iri && object.value === target;
    const reverse = symmetric && subject.value === target && object.value === change.iri;
    if (!forward && !reverse) return true;
    removed.set(subject.value, { subject: subject.value, predicate, object });
    return false;
  });
  // Either endpoint may have been introduced solely by this assertion.
  const { classes } = projectOntology({ statements: remaining }).projection;
  if (!removed.size || !classes.includes(change.iri) || !classes.includes(target)) {
    throw new LatticeError({ code: "UNSUPPORTED_EDIT" });
  }
  return [...removed.values()];
}

export async function prepareChange({ proposal, dependencies }: {
  readonly proposal: ChangeProposal & { readonly expectedCandidateRevision?: string | undefined };
  readonly dependencies: PreparationDependencies;
}): Promise<Result<Candidate, PreparationFailure>> {
  const { expectedRevision, change, reason, expectedCandidateRevision } = proposal;
  const { repository, parser, writer, validator } = dependencies;
  const loaded = await repository.load({ maxBytes: maxValidationBytes });
  if (!loaded.ok) return loaded;
  const { document, revision } = loaded.value;
  if (revision !== expectedRevision) return { ok: false, error: new LatticeError({ code: "REVISION_CONFLICT" }) };

  const parsed = parser.parse({ document });
  if (!parsed.ok) return parsed;
  const statements = parsed.value;
  if (statements.some(statement => statement.predicate === owl + "imports")) {
    return { ok: false, error: new LatticeError({ code: "IMPORTS_DISABLED" }) };
  }
  let removed: NamedAssertion[];
  try {
    const { projection } = projectOntology({ statements });
    const ontology = Ontology.reconstitute(projection);
    if (change.kind === "addClass" || change.kind === "addSubclass"
      || change.kind === "defineObjectProperty" || change.kind === "defineDataProperty") {
      checkNewIri({ iri: change.iri, statements });
    }
    ontology.apply({ change, reason });
    removed = assertionsToRemove({ statements, change });
  } catch (error) {
    if (!(error instanceof LatticeError)) throw error;
    const code = editErrors.find(candidate => candidate === error.code);
    if (!code) throw error;
    return { ok: false, error: new LatticeError({ code, cause: error }) };
  }

  const added = changeAssertions({ statements, change, reason });
  const candidate = writer.edit({ document, added, removed });
  if (!candidate.ok) return candidate;
  if (expectedCandidateRevision && candidate.value.revision !== expectedCandidateRevision) {
    return { ok: false, error: new LatticeError({ code: "PREVIEW_MISMATCH" }) };
  }
  const checked = await validator.check({ document: candidate.value.document });
  if (!checked.ok) return checked;
  const report = checked.value;
  const diff = { added, removed };
  return { ok: true, value: { ...candidate.value, diff, report, canApply: report.classSatisfiability === "passed" } };
}
