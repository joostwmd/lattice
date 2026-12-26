import { FileValidationCache } from "../../infrastructure/filesystem/file-validation-cache.js";
import { basename, dirname, resolve } from "node:path";
import { FileOntologyRepository } from "../../infrastructure/filesystem/file-ontology-repository.js";
import { HermitOntologyValidator } from "../../infrastructure/hermit/hermit-ontology-validator.js";
import { N3TurtleParser } from "../../infrastructure/turtle/n3-turtle-parser.js";
import { N3TurtleWriter } from "../../infrastructure/turtle/n3-turtle-writer.js";
import { startListeners } from "./listeners.js";

function port({ key, fallback }: { readonly key: string; readonly fallback: number }) {
  const value = process.env[key] ?? String(fallback);
  if (!/^\d+$/.test(value) || Number(value) > 65535) throw new Error(`${key} must be an integer between 0 and 65535.`);
  return Number(value);
}

function main() {
  const env = process.env;
  if (!env.LATTICE_MODEL_DIR?.trim()) throw new Error("Set LATTICE_MODEL_DIR to the directory containing ontology.ttl.");
  const modelDir = resolve(env.LATTICE_MODEL_DIR);
  const project = env.LATTICE_PROJECT_NAME?.trim() || basename(basename(modelDir) === ".lattice" ? dirname(modelDir) : modelDir);
  const hostname = env.LATTICE_LISTEN_HOST || "127.0.0.1";
  const repository = new FileOntologyRepository({ modelDir });
  const { api, mcp, stop } = startListeners({
    hostname, project, webDir: resolve("dist/web"),
    apiPort: port({ key: "LATTICE_PORT", fallback: 4310 }),
    mcpPort: port({ key: "LATTICE_MCP_PORT", fallback: 4311 }),
    repository, revisionSource: repository, cache: new FileValidationCache({ modelDir }),
    parser: new N3TurtleParser(),
    writer: new N3TurtleWriter(),
    validator: new HermitOntologyValidator(),
  });
  console.log(`Canvas http://${hostname}:${api.port}  MCP http://${hostname}:${mcp.port}/mcp`);
  process.once("SIGINT", () => void stop());
  process.once("SIGTERM", () => void stop());
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Lattice could not start.");
  process.exitCode = 1;
}
