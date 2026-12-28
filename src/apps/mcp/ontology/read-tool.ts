import type { ValidationReport } from "../../../application/ports/ontology-validator.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { readOntologyQuerySchema } from "../../../application/use-cases/read-ontology/contract.js";
import { ReadOntology, type ReadOntologyArgs } from "../../../application/use-cases/read-ontology/read-ontology.js";
import { toolResult } from "./tool-result.js";

export function registerReadTool({ server, project, dependencies, savedReport }: {
  readonly server: McpServer;
  readonly project: string;
  readonly savedReport: (input: { readonly revision: string }) => ValidationReport | undefined;
  readonly dependencies: ReadOntologyArgs["dependencies"];
}) {
  server.registerTool("read_ontology", {
    description: "Read this project's revision, classes, subclass and disjointness assertions, object properties, data properties with XSD datatypes, OWL restrictions, inverse properties, class definitions, property characteristics, individuals, asserted facts, cached validation and inferences when available, change reasons, context purposes, aggregate roots, owned entities, value objects, references, invariants, commands, published domain events and reactions. A reaction subscribes to eventIri and triggers commandIri. Its subscriber is the target command’s aggregate.",
    inputSchema: readOntologyQuerySchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, query => toolResult({
    result: new ReadOntology({ query, dependencies }).execute().then(result => {
      if (!result.ok) return result;
      const report = savedReport(result.value);
      return report ? { ok: true as const, value: { ...result.value, report } } : result;
    }),
    metadata: { schemaVersion: 1, project },
    unexpectedError: "READ_ONTOLOGY_FAILED",
  }));
}
