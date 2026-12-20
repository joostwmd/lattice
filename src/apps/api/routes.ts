import { Hono } from "hono";
import { getModel } from "./canvas/get-model.js";
import { serveAssets } from "./canvas/serve-assets.js";

type ApiOptions = Parameters<typeof getModel>[0] & {
  readonly webDir: string;
};

export function createApiRoutes({ webDir, ...model }: ApiOptions) {
  const routes = new Hono();
  routes.use("*", async (c, next) => {
    if (c.req.method !== "GET") return c.body(null, 405, { Allow: "GET" });
    await next();
  });
  routes.get("/api/model", () => getModel(model));
  routes.get("*", c => serveAssets({ pathname: c.req.path, webDir }));
  return routes;
}
