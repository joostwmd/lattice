import manifest from "../../../package.json" with { type: "json" };
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { readOntologyQuerySchema } from "../../application/use-cases/read-ontology/contract.js";
import { ValidateOntology } from "../../application/use-cases/validate-ontology/validate-ontology.js";
import { validateOntologyQuerySchema } from "../../application/use-cases/validate-ontology/contract.js";
import type { OntologyValidator } from "../../application/ports/ontology-validator.js";
import { LatticeError } from "../../domain/errors.js";
import { readModel, type Project } from "./model.js";

interface McpRequest {
  readonly request: IncomingMessage;
  readonly response: ServerResponse;
  readonly project: Project;
  readonly validator: OntologyValidator;
}

function toolResponse({ data, isError }: { readonly data: Record<string, unknown>; readonly isError: boolean }) {
  return { isError, structuredContent: data, content: [{ type: "text" as const, text: JSON.stringify(data) }] };
}

export async function serveMcp({ request, response, project, validator }: McpRequest) {
  // Each POST has an independent transport. This tool needs no cross-request session state.
  const server = new McpServer({ name: "lattice", version: manifest.version });
  server.registerTool("read_ontology", {
    description: "Read this project's current ontology revision and asserted class relationships.",
    inputSchema: readOntologyQuerySchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async () => {
    const result = await readModel(project);
    const data = result.ok ? result.value : { error: result.error.toJSON() };
    return toolResponse({ data, isError: !result.ok });
  });
  server.registerTool("validate_ontology", {
    description: "Check this project's current revision for OWL 2 DL profile violations, inconsistency and impossible named classes.",
    inputSchema: validateOntologyQuerySchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async query => {
    try {
      const result = await new ValidateOntology({
        query, dependencies: { repository: project.dependencies.repository, validator },
      }).execute();
      const data = result.ok ? { project: project.project, ...result.value } : { error: result.error.toJSON() };
      return toolResponse({ data, isError: !result.ok });
    } catch (cause) {
      const error = cause instanceof LatticeError ? cause : new LatticeError({ code: "VALIDATE_ONTOLOGY_FAILED", cause });
      return toolResponse({ data: { error: error.toJSON() }, isError: true });
    }
  });
  const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
  response.once("close", () => { void server.close(); });
  await server.connect(transport);
  await transport.handleRequest(request, response);
}
