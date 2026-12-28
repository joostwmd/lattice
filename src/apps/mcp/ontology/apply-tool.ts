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
    description: "Save an approved ontology change or ordered batch atomically, including individuals, facts, rules, entity renames, removals, bounded contexts, aggregate ownership, commands, events, reactions and migration to native design RDF. Pass the preview's candidateRevision as expectedCandidateRevision to save only the reviewed change. Rechecks the revision and validates before saving.",
    inputSchema: applyOntologyChangeCommandSchema,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  }, command => toolResult({
    result: apply({ command }),
    metadata: { project },
    unexpectedError: "APPLY_ONTOLOGY_CHANGE_FAILED",
  }));
}
