import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import manifest from "../../../package.json" with { type: "json" };
import type { ReadOntologyArgs } from "../../application/use-cases/read-ontology/read-ontology.js";
import { registerReadTool } from "./ontology/read-tool.js";
import { registerValidateTool, type RunValidation } from "./ontology/validate-tool.js";

export interface McpOptions {
  readonly project: string;
  readonly dependencies: ReadOntologyArgs["dependencies"];
  readonly validate: RunValidation;
}

export function createMcpServer({ project, dependencies, validate }: McpOptions) {
  const server = new McpServer({ name: "lattice", version: manifest.version });
  registerReadTool({ server, project, dependencies });
  registerValidateTool({ server, project, validate });
  return server;
}
