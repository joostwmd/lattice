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
    description: "Preview a change without saving. Use addClass for a standalone class, addSubclass for a new child, addSubclassOf or removeSubclassOf for existing classes, and addDisjointWith or removeDisjointWith for an unordered pair. Use defineObjectProperty with a fresh iri and existing domainIri and rangeIri. Use defineDataProperty with a fresh iri, existing domainIri and full XSD datatypeIri (string, integer, decimal, boolean or dateTime). Use addRestriction on a class with propertyIri and restriction (min/max/exact with count and optional targetIri, someValuesFrom/allValuesFrom with targetIri, or hasValue with a typed literal or IRI). Set equivalent true only for a full definition. Use defineClassExpression for unionOf/intersectionOf over memberIris. Use addInverseOf with iri and inverseIri of existing object properties. Use defineAggregate for a design decision. Returns the assertion diff, candidate revision and validation report.",
    inputSchema: previewOntologyChangeQuerySchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, query => toolResult({
    result: preview({ query }),
    metadata: { project },
    unexpectedError: "PREVIEW_ONTOLOGY_CHANGE_FAILED",
  }));
}
