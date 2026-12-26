import type { ValidationCache } from "../../application/ports/validation-cache.js";
import { Hono } from "hono";
import type { OntologyRevisionSource, OntologyStore } from "../../application/ports/ontology-repository.js";
import type { OntologyValidator } from "../../application/ports/ontology-validator.js";
import type { TurtleParser, TurtleWriter } from "../../application/ports/turtle-parser.js";
import { ApplyOntologyChange } from "../../application/use-cases/apply-ontology-change/apply-ontology-change.js";
import { PreviewOntologyChange } from "../../application/use-cases/preview-ontology-change/preview-ontology-change.js";
import type { ValidateOntologyQuery } from "../../application/use-cases/validate-ontology/contract.js";
import { ValidateOntology } from "../../application/use-cases/validate-ontology/validate-ontology.js";
import { LatestValidation } from "../api/canvas/latest-validation.js";
import { createApiRoutes } from "../api/routes.js";
import { createMcpRoutes } from "../mcp/routes.js";
import { AutomaticValidation } from "./automatic-validation.js";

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
  readonly cache?: ValidationCache;
  readonly revisionSource?: OntologyRevisionSource;
  readonly pollIntervalMs?: number;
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
  const latestValidation = new LatestValidation({ cache: options.cache });
  const dependencies = { repository, parser };
  const changeDependencies = { ...dependencies, validator, writer: options.writer };
  const canvas = createApiRoutes({ project, webDir, dependencies, latestValidation });
  function check(query: ValidateOntologyQuery) {
    return new ValidateOntology({ query, dependencies: { repository, validator } }).execute();
  }
  const automatic = options.revisionSource && new AutomaticValidation({
    revisionSource: options.revisionSource, cache: options.cache, latestValidation, intervalMs: options.pollIntervalMs ?? 1000, check,
  });
  function foreground<T>({ run }: { readonly run: () => Promise<T> }) {
    return automatic ? automatic.foregroundCheck({ run }) : run();
  }
  const tools = createMcpRoutes({
    project, dependencies,
    savedReport({ revision }) {
      const check = latestValidation.forRevision({ revision });
      return check?.state === "completed" ? check.report : undefined;
    },
    validate: ({ query }) => foreground({ run: () => latestValidation.observe({ result: check(query) }) }),
    preview: ({ query }) => foreground({
      run: () => new PreviewOntologyChange({ query, dependencies: changeDependencies }).execute(),
    }),
    apply: ({ command }) => foreground({
      async run() {
        const result = await new ApplyOntologyChange({ command, dependencies: changeDependencies }).execute();
        if (result.ok) await latestValidation.recordSaved(result.value);
        return result;
      },
    }),
  });
  const api = listen({ hostname, port: apiPort, routes: canvas });
  try {
    const mcp = listen({ hostname, port: mcpPort, routes: tools });
    automatic?.start();
    async function stop({ force = false }: { readonly force?: boolean } = {}) {
      automatic?.stop();
      await Promise.all([api.stop(force), mcp.stop(force)]);
    }
    return { api, mcp, stop };
  } catch (error) {
    void api.stop(true);
    throw error;
  }
}
