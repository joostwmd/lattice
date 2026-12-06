import { ReadOntology, type ReadOntologyArgs } from "../../../application/use-cases/read-ontology/read-ontology.js";

export async function readCommand(dependencies: ReadOntologyArgs["dependencies"]): Promise<number> {
  const result = await new ReadOntology({ query: {}, dependencies }).execute();
  if (!result.ok) throw result.error;
  console.log(JSON.stringify(result.value, null, 2));
  return 0;
}
