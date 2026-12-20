import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ApplyOntologyChange } from "../../../application/use-cases/apply-ontology-change/apply-ontology-change.js";
import {
  applyOntologyChangeCommandSchema, type ApplyOntologyChangeCommand,
} from "../../../application/use-cases/apply-ontology-change/contract.js";
import { toolResult } from "./tool-result.js";

export type RunChange = (input: { readonly command: ApplyOntologyChangeCommand }) => ReturnType<ApplyOntologyChange["execute"]>;

export function registerApplyTool({ server, project, apply }: {
  readonly server: McpServer;
  readonly project: string;
  readonly apply: RunChange;
}) {
  server.registerTool("apply_ontology_change", {
    description: "Add a named subclass or define an aggregate in a bounded context. Check the revision and validate before saving.",
    inputSchema: applyOntologyChangeCommandSchema,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, command => toolResult({
    result: apply({ command }),
    metadata: { project },
    unexpectedError: "APPLY_ONTOLOGY_CHANGE_FAILED",
  }));
}
