import type { OntologyRepository } from "../../../application/ports/ontology-repository.js";
import type { OntologyValidator } from "../../../application/ports/ontology-validator.js";
import { ValidateOntology } from "../../../application/use-cases/validate-ontology/validate-ontology.js";

interface ValidateCommandArgs {
  readonly expectedRevision: string | undefined;
  readonly repository: OntologyRepository;
  readonly validator: OntologyValidator;
}

export async function validateCommand({ expectedRevision, repository, validator }: ValidateCommandArgs): Promise<number> {
  const result = await new ValidateOntology({
    query: { expectedRevision }, dependencies: { repository, validator },
  }).execute();
  if (!result.ok) throw result.error;
  console.log(JSON.stringify(result.value, null, 2));
  return result.value.classSatisfiability === "passed" ? 0 : 1;
}
