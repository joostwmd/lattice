import { Hono } from "hono";
import type { OntologyStore } from "../../application/ports/ontology-repository.js";
import type { OntologyValidator } from "../../application/ports/ontology-validator.js";
import type { TurtleParser, TurtleWriter } from "../../application/ports/turtle-parser.js";
import { ApplyOntologyChange } from "../../application/use-cases/apply-ontology-change/apply-ontology-change.js";
import { PreviewOntologyChange } from "../../application/use-cases/preview-ontology-change/preview-ontology-change.js";
import { ValidateOntology } from "../../application/use-cases/validate-ontology/validate-ontology.js";
import { LatestValidation } from "../api/canvas/latest-validation.js";
import { createApiRoutes } from "../api/routes.js";
import { createMcpRoutes } from "../mcp/routes.js";

interface ListenerOptions {
  readonly hostname: string;
  readonly apiPort: number;
  readonly mcpPort: number;
  readonly webDir: string;
  readonly project: string;
  readonly repository: OntologyStore;
  readonly parser: TurtleParser;
  readonly writer: TurtleWriter;
  readonly validator: OntologyValidator;
}

function isLocalRequest({ headers }: Request) {
  const host = headers.get("host");
  if (!host || !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host)) return false;
  try {
    const origin = headers.get("origin");
    return origin === null || origin === new URL(`http://${host}`).origin;
  } catch {
    return false;
  }
}

function listen({ hostname, port, routes }: { readonly hostname: string; readonly port: number; readonly routes: Hono }) {
  const app = new Hono();
  app.use("*", async (c, next) => {
    if (isLocalRequest(c.req.raw)) await next();
    else c.res = c.body(null, 403);
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Cache-Control", "no-store");
  });
  app.onError((_error, c) => c.body(null, 500));
  app.route("/", routes);
  return Bun.serve({ hostname, port, fetch: app.fetch, idleTimeout: 30, maxRequestBodySize: 1024 * 1024 });
}

export function startListeners(options: ListenerOptions) {
  const { project, webDir, repository, parser, validator, hostname, apiPort, mcpPort } = options;
  if (apiPort !== 0 && apiPort === mcpPort) throw new Error("Use different ports for the API and MCP.");
  const latestValidation = new LatestValidation();
  const dependencies = { repository, parser };
  const changeDependencies = { ...dependencies, validator, writer: options.writer };
  const canvas = createApiRoutes({ project, webDir, dependencies, latestValidation });
  const tools = createMcpRoutes({
    project, dependencies,
    validate: ({ query }) => latestValidation.observe({
      result: new ValidateOntology({ query, dependencies: { repository, validator } }).execute(),
    }),
    preview: ({ query }) => new PreviewOntologyChange({ query, dependencies: changeDependencies }).execute(),
    apply: async ({ command }) => {
      const result = await new ApplyOntologyChange({ command, dependencies: changeDependencies }).execute();
      if (result.ok) latestValidation.recordSaved(result.value);
      return result;
    },
  });
  const api = listen({ hostname, port: apiPort, routes: canvas });
  try {
    const mcp = listen({ hostname, port: mcpPort, routes: tools });
    return { api, mcp };
  } catch (error) {
    void api.stop(true);
    throw error;
  }
}
