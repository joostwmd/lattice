import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { OntologyRepository } from "../../../application/ports/ontology-repository.js";
import type { OntologyValidator } from "../../../application/ports/ontology-validator.js";
import { validateOntologyQuerySchema } from "../../../application/use-cases/validate-ontology/contract.js";
import { ValidateOntology } from "../../../application/use-cases/validate-ontology/validate-ontology.js";
import { toolResult } from "./tool-result.js";

export function registerValidateTool({ server, project, repository, validator }: {
  readonly server: McpServer;
  readonly project: string;
  readonly repository: OntologyRepository;
  readonly validator: OntologyValidator;
}) {
  server.registerTool("validate_ontology", {
    description: "Check this project's current revision for OWL 2 DL profile violations, inconsistency and impossible named classes.",
    inputSchema: validateOntologyQuerySchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, query => toolResult({
    result: new ValidateOntology({ query, dependencies: { repository, validator } }).execute(),
    metadata: { project },
    unexpectedError: "VALIDATE_ONTOLOGY_FAILED",
  }));
}
