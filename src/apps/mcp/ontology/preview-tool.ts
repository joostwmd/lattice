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
    description: "Test a scenario or preview an edit without saving. A batch contains 1 to 32 ordered changes and is validated once. Use addIndividual, addType, addObjectAssertion, addDataAssertion, addSameAs or addDifferentFrom for facts. Set negative true on an object or data assertion to deny it explicitly. removeFact and removeRule take an asserted item from the read projection. Combine removal and addition in a batch to replace a rule. renameEntity updates references. removeEntity requires no outstanding references. Use addEquivalentClass or removeEquivalentClass for named classes, addClassExpression for nested Boolean expressions, addPropertyRelation, addPropertyChain, addKey or addPropertyCharacteristic for property axioms and keys. Use addClass for a standalone class, addSubclass for a new child, addSubclassOf or removeSubclassOf for existing classes, and addDisjointWith or removeDisjointWith for an unordered pair. Use defineObjectProperty with a fresh iri and existing domainIri and rangeIri. Use defineDataProperty with a fresh iri, existing domainIri and full XSD datatypeIri (string, integer, decimal, boolean or dateTime). Use addRestriction on a class with propertyIri and restriction (min/max/exact with count and optional targetIri, someValuesFrom/allValuesFrom with targetIri, hasSelf, or hasValue with a typed literal or IRI). Set equivalent true only for a full definition. Use defineClassExpression for unionOf/intersectionOf over memberIris. Use addInverseOf with iri and inverseIri of existing object properties. Use defineContext or updateContext with name and purpose. Use defineAggregate with context, name, existing rootIri, invariants (can be empty), optional members [{iri, role: entity or valueObject}] and references [{targetContext, targetRootIri}]. Targets must already be defined. updateAggregate replaces by context and rootIri and requires all three lists. Use migrateDesign to convert legacy context and aggregate annotations into native RDF. defineDomainEvent takes iri, name, context and rootIri of its publisher. defineCommand takes the same fields for its handler plus emits (existing event IRIs owned by the same aggregate, possibly empty). defineReaction takes iri, name, eventIri and commandIri. Define events before commands and reactions last. Use updateDomainEvent, updateCommand or updateReaction with all fields at the same iri, or removeBehavior with an unreferenced iri. Returns the assertion diff, candidate revision and validation report.",
    inputSchema: previewOntologyChangeQuerySchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, query => toolResult({
    result: preview({ query }),
    metadata: { project },
    unexpectedError: "PREVIEW_ONTOLOGY_CHANGE_FAILED",
  }));
}
