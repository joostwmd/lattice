import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import manifest from "../../../package.json" with { type: "json" };
import type { ReadOntologyArgs } from "../../application/use-cases/read-ontology/read-ontology.js";
import { registerReadTool } from "./ontology/read-tool.js";
import { registerApplyTool, type RunChange } from "./ontology/apply-tool.js";
import { registerValidateTool, type RunValidation } from "./ontology/validate-tool.js";

export interface McpOptions {
  readonly project: string;
  readonly dependencies: ReadOntologyArgs["dependencies"];
  readonly validate: RunValidation;
  readonly apply: RunChange;
}

export function createMcpServer({ project, dependencies, validate, apply }: McpOptions) {
  const server = new McpServer({ name: "lattice", version: manifest.version });
  registerReadTool({ server, project, dependencies });
  registerValidateTool({ server, project, validate });
  registerApplyTool({ server, project, apply });
  return server;
}
