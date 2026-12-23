import { LatticeError } from "../../domain/errors.js";
import { Ontology } from "../../domain/ontology/ontology.js";
import type { Result } from "../execution/result.js";
import type { LoadError, OntologyRepository, OntologySnapshot } from "../ports/ontology-repository.js";
import { maxValidationBytes, type OntologyValidator, type ValidationReport, type ValidatorError } from "../ports/ontology-validator.js";
import type { Assertion, NamedAssertion, ParseError, RdfStatement, TurtleParser, TurtleWriter } from "../ports/turtle-parser.js";
import { changeAssertions, owl, rdfs } from "./annotations.js";
import type { ChangeProposal } from "./change-proposal.js";
import { projectOntology } from "./project-ontology.js";

export interface PreparationDependencies {
  readonly repository: OntologyRepository;
  readonly parser: TurtleParser;
  readonly writer: TurtleWriter;
  readonly validator: OntologyValidator;
}

export type PreparationFailure = LoadError | ParseError | ValidatorError | "REVISION_CONFLICT" | "PREVIEW_MISMATCH"
  | "IRI_IN_USE" | "UNKNOWN_CLASS" | "DUPLICATE_AGGREGATE" | "INVALID_DESIGN" | "SUBCLASS_NOT_ASSERTED" | "UNSUPPORTED_EDIT";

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
  "urn:lattice:", owl, rdfs, "http://www.w3.org/1999/02/22-rdf-syntax-ns#", "http://www.w3.org/2001/XMLSchema#",
];

function checkNewIri({ iri, statements }: { readonly iri: string; readonly statements: readonly RdfStatement[] }) {
  const inUse = statements.some(({ subject, predicate, object }) =>
    (subject.kind === "iri" && subject.value === iri) || predicate === iri
    || (object.kind === "iri" && object.value === iri) || (object.kind === "literal" && object.datatype === iri));
  if (inUse || reservedNamespaces.some(namespace => iri.startsWith(namespace))) {
    throw new LatticeError({ code: "IRI_IN_USE" });
  }
}

function checkRemainingClasses({ statements, removed }: {
  readonly statements: readonly RdfStatement[];
  readonly removed: NamedAssertion;
}) {
  // Either endpoint may have been introduced solely by this assertion.
  const remaining = statements.filter(({ subject, predicate, object }) => !(
    subject.kind === "iri" && subject.value === removed.subject && predicate === removed.predicate
    && object.kind === "iri" && object.value === removed.object.value
  ));
  const { classes } = projectOntology({ statements: remaining }).projection;
  if (!classes.includes(removed.subject) || !classes.includes(removed.object.value)) {
    throw new LatticeError({ code: "UNSUPPORTED_EDIT" });
  }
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
  const removed: NamedAssertion | null = change.kind === "removeSubclassOf"
    ? { subject: change.iri, predicate: rdfs + "subClassOf", object: { kind: "iri", value: change.parentIri } }
    : null;
  try {
    const { projection } = projectOntology({ statements });
    const ontology = Ontology.reconstitute(projection);
    if (change.kind === "addSubclass") checkNewIri({ iri: change.iri, statements });
    ontology.apply({ change, reason });
    if (removed) checkRemainingClasses({ statements, removed });
  } catch (error) {
    if (!(error instanceof LatticeError)) throw error;
    const { code } = error;
    if (code === "IRI_IN_USE" || code === "UNKNOWN_CLASS" || code === "DUPLICATE_AGGREGATE"
      || code === "INVALID_DESIGN" || code === "SUBCLASS_NOT_ASSERTED" || code === "UNSUPPORTED_EDIT") {
      return { ok: false, error: new LatticeError({ code, cause: error }) };
    }
    throw error;
  }

  const added = changeAssertions({ statements, change, reason });
  const candidate = writer.edit({ document, added, removed: removed ? [removed] : [] });
  if (!candidate.ok) return candidate;
  if (expectedCandidateRevision && candidate.value.revision !== expectedCandidateRevision) {
    return { ok: false, error: new LatticeError({ code: "PREVIEW_MISMATCH" }) };
  }
  const checked = await validator.check({ document: candidate.value.document });
  if (!checked.ok) return checked;
  const report = checked.value;
  const diff = { added, removed: removed ? [removed] : [] };
  return { ok: true, value: { ...candidate.value, diff, report, canApply: report.classSatisfiability === "passed" } };
}
