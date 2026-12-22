import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { PreviewOntologyChange } from "../../../application/use-cases/preview-ontology-change/preview-ontology-change.js";
import {
  previewOntologyChangeQuerySchema, type PreviewOntologyChangeQuery,
} from "../../../application/use-cases/preview-ontology-change/contract.js";
import { toolResult } from "./tool-result.js";

export type RunPreview = (input: { readonly query: PreviewOntologyChangeQuery }) => ReturnType<PreviewOntologyChange["execute"]>;

export function registerPreviewTool({ server, project, preview }: {
  readonly server: McpServer;
  readonly project: string;
  readonly preview: RunPreview;
}) {
  server.registerTool("preview_ontology_change", {
    description: "Preview adding a subclass, removing an asserted subclass edge, or defining an aggregate. Return the assertion diff, candidate revision and validation report without saving or updating the canvas.",
    inputSchema: previewOntologyChangeQuerySchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, query => toolResult({
    result: preview({ query }),
    metadata: { project },
    unexpectedError: "PREVIEW_ONTOLOGY_CHANGE_FAILED",
  }));
}
