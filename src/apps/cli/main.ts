#!/usr/bin/env bun
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { validateCommand } from "./ontology/validate-command.js";
import { HermitOntologyValidator } from "../../infrastructure/hermit/hermit-ontology-validator.js";
import { readCommand } from "./ontology/read-command.js";
import { LatticeError } from "../../domain/errors.js";
import { FileOntologyRepository } from "../../infrastructure/filesystem/file-ontology-repository.js";
import { N3TurtleParser } from "../../infrastructure/turtle/n3-turtle-parser.js";

const usage = "Usage: lattice <read|validate> [--project-root <path>] (or set LATTICE_MODEL_DIR); validate accepts --expected-revision <sha256>";

interface CliInput {
  readonly args: readonly string[];
  readonly configuredModelDir: string | undefined;
}

function parseInvocation({ args, configuredModelDir }: CliInput) {
  const [command] = args;
  if (command !== "read" && command !== "validate") return;
  try {
    const { values } = parseArgs({
      args: args.slice(1),
      options: {
        "project-root": { type: "string", multiple: true },
        "expected-revision": { type: "string", multiple: true },
      },
      allowPositionals: false,
    });
    const revisions = values["expected-revision"];
    if (revisions && (command !== "validate" || revisions.length !== 1)) return;
    const roots = values["project-root"];
    let modelDir: string;
    if (configuredModelDir !== undefined && configuredModelDir.trim() && !roots) modelDir = resolve(configuredModelDir);
    else if (configuredModelDir === undefined && roots?.length === 1 && roots[0]?.trim()) modelDir = resolve(roots[0], ".lattice");
    else return;
    return { command, modelDir, expectedRevision: revisions?.[0] };
  } catch {
    return;
  }
}

async function main(input: CliInput): Promise<number> {
  const [command, option] = input.args;
  const showHelp = input.args.length === 1 && command === "--help";
  const showCommandHelp = input.args.length === 2 && (command === "read" || command === "validate") && option === "--help";
  if (showHelp || showCommandHelp) {
    console.log(usage);
    return 0;
  }
  const invocation = parseInvocation(input);
  if (!invocation) {
    console.error(JSON.stringify({ code: "INVALID_ARGUMENTS", message: usage }));
    return 2;
  }
  const repository = new FileOntologyRepository({ modelDir: invocation.modelDir });
  if (invocation.command === "validate") {
    return validateCommand({ repository, expectedRevision: invocation.expectedRevision, validator: new HermitOntologyValidator() });
  }
  return readCommand({ repository, parser: new N3TurtleParser() });
}

try {
  process.exitCode = await main({
    args: process.argv.slice(2),
    configuredModelDir: process.env.LATTICE_MODEL_DIR,
  });
} catch (cause) {
  const error = cause instanceof LatticeError ? cause : new LatticeError({ code: process.argv[2] === "validate" ? "VALIDATE_ONTOLOGY_FAILED" : "READ_ONTOLOGY_FAILED", cause });
  console.error(JSON.stringify(error));
  process.exitCode = error.code === "INVALID_USE_CASE_INPUT" ? 2 : 1;
}
