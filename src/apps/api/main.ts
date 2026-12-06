import { basename, dirname, resolve } from "node:path";
import { FileOntologyRepository } from "../../infrastructure/filesystem/file-ontology-repository.js";
import { HermitOntologyValidator } from "../../infrastructure/hermit/hermit-ontology-validator.js";
import { N3TurtleParser } from "../../infrastructure/turtle/n3-turtle-parser.js";
import { resolveCredential } from "../mcp/credential.js";
import { createApiRoutes } from "./routes.js";

function main() {
  const env = process.env;
  if (!env.LATTICE_MODEL_DIR?.trim()) throw new Error("Set LATTICE_MODEL_DIR to the directory containing ontology.ttl.");
  const modelDir = resolve(env.LATTICE_MODEL_DIR);
  const webDir = resolve("dist/web");
  const project = env.LATTICE_PROJECT_NAME?.trim() || basename(basename(modelDir) === ".lattice" ? dirname(modelDir) : modelDir);
  const port = Number(env.LATTICE_PORT ?? 4310);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("LATTICE_PORT must be an integer between 0 and 65535.");
  const host = env.LATTICE_LISTEN_HOST || "127.0.0.1";
  const credential = resolveCredential({
    token: env.LATTICE_MCP_TOKEN, tokenFile: env.LATTICE_MCP_TOKEN_FILE, modelDir, webDir,
  });
  const routes = createApiRoutes({
    dependencies: {
      repository: new FileOntologyRepository({ modelDir }),
      parser: new N3TurtleParser(),
    },
    validator: new HermitOntologyValidator(),
    project,
    token: credential.token,
    webDir,
  });
  // Allow the validator's 15-second deadline to complete before Bun expires an idle request.
  const server = Bun.serve({ port, hostname: host, fetch: routes.fetch, idleTimeout: 30 });
  if (credential.file) console.error(`MCP bearer token file: ${credential.file}`);
  console.log(`Lattice listening on ${host}:${server.port}`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Lattice could not start.");
  process.exitCode = 1;
}
