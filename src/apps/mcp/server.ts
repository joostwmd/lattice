import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import manifest from "../../../package.json" with { type: "json" };
import type { ReadOntologyArgs } from "../../application/use-cases/read-ontology/read-ontology.js";
import { registerReadTool } from "./ontology/read-tool.js";
import { registerTraceTool } from "./ontology/trace-tool.js";
import { registerPreviewTool, type RunPreview } from "./ontology/preview-tool.js";
import { registerApplyTool, type RunChange } from "./ontology/apply-tool.js";
import { registerValidateTool, type RunValidation } from "./ontology/validate-tool.js";

export interface McpOptions {
  readonly project: string;
  readonly savedReport: Parameters<typeof registerReadTool>[0]["savedReport"];
  readonly dependencies: ReadOntologyArgs["dependencies"];
  readonly validate: RunValidation;
  readonly preview: RunPreview;
  readonly apply: RunChange;
}

export function createMcpServer({ project, dependencies, savedReport, validate, preview, apply }: McpOptions) {
  const server = new McpServer({ name: "lattice", version: manifest.version });
  registerReadTool({ server, project, dependencies, savedReport });
  registerValidateTool({ server, project, validate });
  registerPreviewTool({ server, project, preview });
  registerApplyTool({ server, project, apply });
  registerTraceTool({ server, project, dependencies });
  return server;
}
