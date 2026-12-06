import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { validateOntologyQuerySchema, type ValidateOntologyQuery } from "../../../application/use-cases/validate-ontology/contract.js";
import type { ValidateOntology } from "../../../application/use-cases/validate-ontology/validate-ontology.js";
import { toolResult } from "./tool-result.js";

export type RunValidation = (input: { readonly query: ValidateOntologyQuery }) => ReturnType<ValidateOntology["execute"]>;

export function registerValidateTool({ server, project, validate }: {
  readonly server: McpServer;
  readonly project: string;
  readonly validate: RunValidation;
}) {
  server.registerTool("validate_ontology", {
    description: "Check this project's current revision for OWL 2 DL profile violations, inconsistency and impossible named classes.",
    inputSchema: validateOntologyQuerySchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, query => toolResult({
    result: validate({ query }),
    metadata: { project },
    unexpectedError: "VALIDATE_ONTOLOGY_FAILED",
  }));
}
