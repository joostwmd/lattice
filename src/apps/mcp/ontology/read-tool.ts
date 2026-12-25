import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { readOntologyQuerySchema } from "../../../application/use-cases/read-ontology/contract.js";
import { ReadOntology, type ReadOntologyArgs } from "../../../application/use-cases/read-ontology/read-ontology.js";
import { toolResult } from "./tool-result.js";

export function registerReadTool({ server, project, dependencies }: {
  readonly server: McpServer;
  readonly project: string;
  readonly dependencies: ReadOntologyArgs["dependencies"];
}) {
  server.registerTool("read_ontology", {
    description: "Read this project's revision, classes, subclass and disjointness assertions, object properties, data properties with XSD datatypes, change reasons, bounded contexts, aggregates and invariants.",
    inputSchema: readOntologyQuerySchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, query => toolResult({
    result: new ReadOntology({ query, dependencies }).execute(),
    metadata: { schemaVersion: 1, project },
    unexpectedError: "READ_ONTOLOGY_FAILED",
  }));
}
