import { LatticeError } from "../../../domain/errors.js";
import { Ontology } from "../../../domain/ontology/ontology.js";
import type { Result } from "../../execution/result.js";
import { UseCase } from "../../execution/use-case.js";
import { changeAssertions, owl, rdfs } from "../../ontology/annotations.js";
import { projectOntology } from "../../ontology/project-ontology.js";
import type { OntologyStore } from "../../ports/ontology-repository.js";
import { maxValidationBytes, type OntologyValidator } from "../../ports/ontology-validator.js";
import type { RdfStatement, TurtleParser, TurtleWriter } from "../../ports/turtle-parser.js";
import {
  applyOntologyChangeCommandSchema, RejectedChange,
  type AppliedChange, type ApplyOntologyChangeCommand, type ChangeFailure,
} from "./contract.js";

interface Dependencies {
  readonly repository: OntologyStore;
  readonly parser: TurtleParser;
  readonly writer: TurtleWriter;
  readonly validator: OntologyValidator;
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

export class ApplyOntologyChange extends UseCase<
  typeof applyOntologyChangeCommandSchema, Dependencies, AppliedChange, ChangeFailure
> {
  protected readonly unexpectedError = "APPLY_ONTOLOGY_CHANGE_FAILED";

  constructor({ command, dependencies }: { readonly command: ApplyOntologyChangeCommand; readonly dependencies: Dependencies }) {
    super({ input: command, schema: applyOntologyChangeCommandSchema, dependencies });
  }

  protected async handle({ expectedRevision, change, reason }: ApplyOntologyChangeCommand):
    Promise<Result<AppliedChange, ChangeFailure>> {
    const { repository, parser, writer, validator } = this.dependencies;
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
    try {
      const { projection } = projectOntology({ statements });
      const ontology = Ontology.reconstitute(projection);
      if (change.kind === "addSubclass") checkNewIri({ iri: change.iri, statements });
      ontology.apply({ change, reason });
    } catch (error) {
      if (!(error instanceof LatticeError)) throw error;
      const { code } = error;
      if (code === "IRI_IN_USE" || code === "UNKNOWN_CLASS" || code === "DUPLICATE_AGGREGATE" || code === "INVALID_DESIGN") {
        return { ok: false, error: new LatticeError({ code, cause: error }) };
      }
      throw error;
    }

    const candidate = writer.edit({ document, added: changeAssertions({ statements, change, reason }), removed: null });
    if (!candidate.ok) return candidate;
    const checked = await validator.check({ document: candidate.value.document });
    if (!checked.ok) return checked;
    const report = checked.value;
    if (report.classSatisfiability !== "passed") return { ok: false, error: new RejectedChange({ report }) };

    const saved = await repository.saveIfCurrent({ document: candidate.value.document, expectedRevision });
    if (!saved.ok) return saved;
    return { ok: true, value: { revision: saved.value, change, reason, report } };
  }
}
