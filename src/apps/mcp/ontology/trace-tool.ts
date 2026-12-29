import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ProjectionDependencies } from "../../../application/ontology/load-projection.js";
import { traceScenarioQuerySchema } from "../../../application/use-cases/trace-scenario/contract.js";
import { TraceScenario } from "../../../application/use-cases/trace-scenario/trace-scenario.js";
import { toolResult } from "./tool-result.js";

export function registerTraceTool({ server, project, dependencies }: {
  readonly server: McpServer;
  readonly project: string;
  readonly dependencies: ProjectionDependencies;
}) {
  server.registerTool("trace_scenario", {
    description: "Follow possible outcomes from commandIri through emitted events and subscriber commands. Optionally pin expectedRevision from read_ontology. Steps link to zero-based parentIndex. A cycle returns to an ancestor and a rejoin shares a prior branch (repeatOf). Siblings have no execution order. No commands run or files change.",
    inputSchema: traceScenarioQuerySchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, query => toolResult({
    result: new TraceScenario({ query, dependencies }).execute(),
    metadata: { project, schemaVersion: 1 },
    unexpectedError: "TRACE_SCENARIO_FAILED",
  }));
}
