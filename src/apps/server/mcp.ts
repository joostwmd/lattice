import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { OntologyValidator } from "../../application/ports/ontology-validator.js";
import { createMcpServer } from "../mcp/server.js";
import type { Project } from "./model.js";

interface McpRequest {
  readonly request: IncomingMessage;
  readonly response: ServerResponse;
  readonly project: Project;
  readonly validator: OntologyValidator;
}

export async function serveMcp({ request, response, project, validator }: McpRequest) {
  const server = createMcpServer({ ...project, validator });
  const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
  response.once("close", () => { void server.close(); });
  await server.connect(transport);
  await transport.handleRequest(request, response);
}
