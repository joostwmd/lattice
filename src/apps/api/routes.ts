import { LatestValidation } from "./canvas/latest-validation.js";
import { ValidateOntology } from "../../application/use-cases/validate-ontology/validate-ontology.js";
import type { OntologyValidator } from "../../application/ports/ontology-validator.js";
import { Hono } from "hono";
import { createMcpRoutes } from "../mcp/routes.js";
import type { McpOptions } from "../mcp/server.js";
import { getModel } from "./canvas/get-model.js";
import { serveAssets } from "./canvas/serve-assets.js";

interface ApiOptions extends Omit<McpOptions, "validate"> {
  readonly validator: OntologyValidator;
  readonly token: string;
  readonly webDir: string;
}

export function createApiRoutes({ webDir, token, project, dependencies, validator }: ApiOptions) {
  const latestValidation = new LatestValidation();
  const routes = new Hono();
  routes.use("*", async (c, next) => {
    if (isLocalRequest(c.req.raw)) await next();
    else c.res = c.body(null, 403);
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Cache-Control", "no-store");
  });

  routes.route("/mcp", createMcpRoutes({
    token, project, dependencies,
    validate: ({ query }) => latestValidation.observe({
      result: new ValidateOntology({ query, dependencies: { repository: dependencies.repository, validator } }).execute(),
    }),
  }));
  routes.use("*", async (c, next) => {
    if (c.req.method !== "GET") return c.body(null, 405, { Allow: "GET" });
    await next();
  });
  routes.get("/api/model", () => getModel({ project, dependencies, latestValidation }));
  routes.get("*", c => serveAssets({ pathname: c.req.path, webDir }));
  routes.onError((_error, c) => c.body(null, 500));
  return routes;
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
