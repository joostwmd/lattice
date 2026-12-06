#!/usr/bin/env bun
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { ReadOntology } from "../../src/application/use-cases/read-ontology/read-ontology.js";
import { LatticeError } from "../../src/domain/errors.js";
import { FileOntologyRepository } from "../../src/infrastructure/filesystem/file-ontology-repository.js";
import { N3TurtleParser } from "../../src/infrastructure/turtle/n3-turtle-parser.js";

const usage = "Usage: lattice read --project-root <path> or LATTICE_MODEL_DIR=<path> lattice read";

interface CliInput {
  readonly args: readonly string[];
  readonly configuredModelDir: string | undefined;
}

function resolveModelDirectory({ args, configuredModelDir }: CliInput): string | undefined {
  if (args[0] !== "read") return;
  let roots: string[] | undefined;
  try {
    const { values } = parseArgs({
      args: args.slice(1),
      options: { "project-root": { type: "string", multiple: true } },
      allowPositionals: false,
    });
    roots = values["project-root"];
  } catch {
    return;
  }
  if (configuredModelDir !== undefined) {
    if (!roots && configuredModelDir.trim()) return resolve(configuredModelDir);
  } else if (roots?.length === 1 && roots[0]?.trim()) {
    return resolve(roots[0], ".lattice");
  }
}

async function main(input: CliInput): Promise<number> {
  const [command, option] = input.args;
  const showHelp = input.args.length === 1 && command === "--help";
  const showReadHelp = input.args.length === 2 && command === "read" && option === "--help";
  if (showHelp || showReadHelp) {
    console.log(usage);
    return 0;
  }
  const modelDir = resolveModelDirectory(input);
  if (!modelDir) {
    console.error(JSON.stringify({ code: "INVALID_ARGUMENTS", message: usage }));
    return 2;
  }
  const dependencies = {
    repository: new FileOntologyRepository({ modelDir }),
    parser: new N3TurtleParser(),
  };
  const result = await new ReadOntology({ query: {}, dependencies }).execute();
  if (!result.ok) {
    console.error(JSON.stringify(result.error));
    return 1;
  }
  console.log(JSON.stringify(result.value, null, 2));
  return 0;
}

try {
  process.exitCode = await main({
    args: process.argv.slice(2),
    configuredModelDir: process.env.LATTICE_MODEL_DIR,
  });
} catch (cause) {
  const error = cause instanceof LatticeError ? cause : new LatticeError({ code: "READ_ONTOLOGY_FAILED", cause });
  console.error(JSON.stringify(error));
  process.exitCode = 1;
}
