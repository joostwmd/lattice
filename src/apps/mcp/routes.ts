import { Hono } from "hono";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createMcpServer, type McpOptions } from "./server.js";

export function createMcpRoutes(options: McpOptions) {
  const routes = new Hono();

  routes.all("/mcp", async c => {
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
