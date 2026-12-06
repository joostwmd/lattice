import { timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createMcpServer, type McpOptions } from "./server.js";

export function createMcpRoutes({ token, ...options }: McpOptions & { readonly token: string }) {
  const routes = new Hono();
  const credential = Buffer.from(`Bearer ${token}`);

  routes.all("/", async c => {
    const supplied = Buffer.from(c.req.header("authorization") ?? "");
    if (supplied.length !== credential.length || !timingSafeEqual(supplied, credential)) {
      return c.body(null, 401, { "WWW-Authenticate": 'Bearer realm="Lattice"' });
    }
    if (c.req.method !== "POST") return c.body(null, 405, { Allow: "POST" });

    // Stateless JSON transport: each POST owns its server through the completed response.
    const server = createMcpServer(options);
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    try {
      await server.connect(transport);
      return await transport.handleRequest(c.req.raw);
    } finally {
      await server.close();
    }
  });
  return routes;
}
