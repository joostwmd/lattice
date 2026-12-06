import manifest from "../../../package.json" with { type: "json" };
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { readOntologyQuerySchema } from "../../application/use-cases/read-ontology/contract.js";
import { readModel, type Project } from "./model.js";

interface McpRequest {
  readonly request: IncomingMessage;
  readonly response: ServerResponse;
  readonly project: Project;
}

export async function serveMcp({ request, response, project }: McpRequest) {
  // Each POST has an independent transport. This tool needs no cross-request session state.
  const server = new McpServer({ name: "lattice", version: manifest.version });
  server.registerTool("read_ontology", {
    description: "Read this project's current ontology revision and asserted class relationships.",
    inputSchema: readOntologyQuerySchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async () => {
    const result = await readModel(project);
    const data = result.ok ? result.value : { error: result.error.toJSON() };
    return {
      isError: !result.ok,
      structuredContent: data,
      content: [{ type: "text", text: JSON.stringify(data) }],
    };
  });
  const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
  response.once("close", () => { void server.close(); });
  await server.connect(transport);
  await transport.handleRequest(request, response);
}
