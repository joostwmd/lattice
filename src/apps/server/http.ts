import { timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join } from "node:path";
import type { OntologyValidator } from "../../application/ports/ontology-validator.js";
import { serveMcp } from "./mcp.js";
import { readModel, type Project } from "./model.js";

interface ServerOptions extends Project {
  readonly token: string;
  readonly validator: OntologyValidator;
  readonly webDir: string;
}

function isLocalRequest({ headers }: { readonly headers: IncomingHttpHeaders }) {
  const { host, origin } = headers;
  if (!host || !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host)) return false;
  try {
    const local = new URL(`http://${host}`);
    return origin === undefined || origin === local.origin;
  } catch {
    return false;
  }
}

const mimeTypes: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

interface HttpExchange {
  readonly request: IncomingMessage;
  readonly response: ServerResponse;
}

async function serveAsset({ pathname, response, webDir }: {
  readonly pathname: string;
  readonly response: ServerResponse;
  readonly webDir: string;
}) {
  const asset = pathname === "/" ? "/index.html" : pathname;
  const mimeType = mimeTypes[extname(asset)];
  if (mimeType && /^\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(asset)) {
    try {
      const bytes = await readFile(join(webDir, asset));
      response.writeHead(200, { "Content-Type": mimeType }).end(bytes);
      return;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && ["ENOENT", "ENOTDIR", "EISDIR"].includes(String(error.code)))) throw error;
    }
  }
  response.writeHead(404).end();
}

const statusByReadError: Readonly<Record<string, number>> = {
  MODEL_MISSING: 404,
  INVALID_TURTLE: 422,
  INVALID_UTF8: 422,
  UNSUPPORTED_MODEL: 422,
};

export function createLatticeServer({ token, webDir, validator, ...project }: ServerOptions) {
  const credential = Buffer.from(`Bearer ${token}`);

  async function handle({ request, response }: HttpExchange) {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Cache-Control", "no-store");
    if (!isLocalRequest(request)) {
      response.writeHead(403).end();
      return;
    }
    const pathname = request.url?.split("?")[0] ?? "";
    if (pathname === "/mcp") {
      const supplied = Buffer.from(request.headers.authorization ?? "");
      if (supplied.length !== credential.length || !timingSafeEqual(supplied, credential)) {
        response.writeHead(401, { "WWW-Authenticate": 'Bearer realm="Lattice"' }).end();
      } else if (request.method !== "POST") {
        response.writeHead(405, { Allow: "POST" }).end();
      } else {
        await serveMcp({ request, response, project, validator });
      }
      return;
    }
    if (request.method !== "GET") {
      response.writeHead(405, { Allow: "GET" }).end();
      return;
    }
    if (pathname === "/api/model") {
      const result = await readModel(project);
      response.setHeader("Content-Type", "application/json");
      if (result.ok) {
        response.end(JSON.stringify(result.value));
      } else {
        response.writeHead(statusByReadError[result.error.code] ?? 500).end(JSON.stringify({ error: result.error }));
      }
      return;
    }
    await serveAsset({ pathname, response, webDir });
  }

  return createServer((request, response) => {
    void handle({ request, response }).catch(() => {
      if (response.headersSent) response.destroy();
      else response.writeHead(500).end();
    });
  });
}
