import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../../../src/apps/cli/main.ts", import.meta.url));
const seed = readFileSync(new URL("../../fixtures/online-store.ttl", import.meta.url));
const temporaryRoots = [];

function createProject() {
  const root = mkdtempSync(join(tmpdir(), "lattice-read-"));
  temporaryRoots.push(root);
  const model = join(root, ".lattice");
  mkdirSync(model);
  return { root, model, file: join(model, "ontology.ttl") };
}

/** @param {{readonly args: readonly string[], readonly modelDir?: string}} input */
function invoke({ args, modelDir }) {
  const env = { ...process.env };
  delete env.LATTICE_MODEL_DIR;
  if (modelDir !== undefined) env.LATTICE_MODEL_DIR = modelDir;
  return spawnSync(process.execPath, [cli, ...args], { cwd: tmpdir(), encoding: "utf8", env });
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test("reads the store through either configuration and hashes the original bytes", () => {
  const { root, model, file } = createProject();
  const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(seed.toString().replaceAll("\n", "\r\n"))]);
  writeFileSync(file, bytes);
  const direct = invoke({ args: ["read", "--project-root", root] });
  const mounted = invoke({ args: ["read"], modelDir: model });
  expect([direct.status, mounted.status]).toEqual([0, 0]);
  expect(direct.stderr + mounted.stderr).toBe("");
  expect(mounted.stdout).toBe(direct.stdout);
  const store = "https://example.com/store#";
  expect(JSON.parse(direct.stdout)).toEqual({
    revision: createHash("sha256").update(bytes).digest("hex"),
    validation: "not-run",
    coverageWarnings: [],
    projection: {
      classes: ["DigitalProduct", "Ebook", "PhysicalProduct", "Product"].map(name => store + name),
      subclassEdges: [
        { child: store + "DigitalProduct", parent: store + "Product" },
        { child: store + "Ebook", parent: store + "DigitalProduct" },
        { child: store + "PhysicalProduct", parent: store + "Product" },
      ],
      disjointPairs: [[store + "DigitalProduct", store + "PhysicalProduct"]],
    },
  });
  expect(readFileSync(file)).toEqual(bytes);
  expect(readdirSync(model)).toEqual(["ontology.ttl"]);
  expect(readdirSync(root)).toEqual([".lattice"]);
});

test("reads external object properties alongside unsupported definitions without rewriting Turtle", () => {
  const { root, model, file } = createProject();
  const bytes = Buffer.from(seed + `
:references rdfs:range :Product ; rdfs:domain :Ebook ; a owl:ObjectProperty .
:complex a owl:ObjectProperty ; rdfs:domain :Ebook, :DigitalProduct ; rdfs:range :Product .
:price a owl:DatatypeProperty ; rdfs:domain :Product ; rdfs:range <http://www.w3.org/2001/XMLSchema#decimal> .
`);
  writeFileSync(file, bytes);
  const result = invoke({ args: ["read", "--project-root", root] });
  expect(result.status).toBe(0);
  const view = JSON.parse(result.stdout);
  const ns = "https://example.com/store#";
  expect(view.projection.objectProperties).toEqual([
    { iri: ns + "references", domainIri: ns + "Ebook", rangeIri: ns + "Product" },
  ]);
  expect(view.projection.classes).toHaveLength(4);
  expect(view.projection.dataProperties).toEqual([
    { iri: ns + "price", domainIri: ns + "Product", datatypeIri: "http://www.w3.org/2001/XMLSchema#decimal" },
  ]);
  expect(view.projection.propertyDecisions).toBeUndefined();
  expect(view.coverageWarnings.join(" ")).toContain(ns + "complex");
  expect(view.revision).toBe(createHash("sha256").update(bytes).digest("hex"));
  expect(readFileSync(file)).toEqual(bytes);
  expect(readdirSync(model)).toEqual(["ontology.ttl"]);
});

test.each([
  ["MODEL_MISSING", undefined],
  ["INVALID_UTF8", Buffer.from([0xff])],
  ["INVALID_TURTLE", Buffer.from("@prefix : <https://example.com/> . :Broken a")],
  ["INVALID_TURTLE", Buffer.from("<urn:g> { <urn:s> <urn:p> <urn:o> . }")],
  ["UNSUPPORTED_MODEL", Buffer.from("<relative> <urn:p> <urn:o> .")],
])("reports %s on stderr and preserves input", (code, bytes) => {
  const { root, model, file } = createProject();
  if (bytes) writeFileSync(file, bytes);
  const result = invoke({ args: ["read", "--project-root", root] });
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(JSON.parse(result.stderr).code).toBe(code);
  expect(readdirSync(model)).toEqual(bytes ? ["ontology.ttl"] : []);
  if (bytes) expect(readFileSync(file)).toEqual(bytes);
});

test("declines a symlinked ontology", () => {
  const { root, file } = createProject();
  const other = join(root, "other.ttl");
  writeFileSync(other, seed);
  symlinkSync(other, file);
  const result = invoke({ args: ["read", "--project-root", root] });
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stderr).code).toBe("MODEL_READ_FAILED");
});

test.each([
  [[], undefined],
  [["read"], undefined],
  [["read", "--project-root"], undefined],
  [["read", "--project-root", "one", "--project-root", "two"], undefined],
  [["read", "--project-root", "one"], "/model"],
  [["serve"], "/model"],
])("rejects invalid or ambiguous configuration (%j)", (args, modelDir) => {
  const result = invoke({ args, modelDir });
  expect(result.status).toBe(2);
  expect(result.stdout).toBe("");
  expect(JSON.parse(result.stderr).code).toBe("INVALID_ARGUMENTS");
});
