import { LatticeError } from "../../../src/domain/errors.ts";
import { afterEach, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FileOntologyRepository } from "../../../src/infrastructure/filesystem/file-ontology-repository.ts";
import { FileValidationCache } from "../../../src/infrastructure/filesystem/file-validation-cache.ts";
import { N3TurtleParser } from "../../../src/infrastructure/turtle/n3-turtle-parser.ts";
import { N3TurtleWriter } from "../../../src/infrastructure/turtle/n3-turtle-writer.ts";
import { startListeners } from "../../../src/apps/local/listeners.ts";

const main = fileURLToPath(new URL("../../../src/apps/local/main.ts", import.meta.url));
const store = readFileSync(new URL("../../fixtures/online-store.ttl", import.meta.url));
const cleanup = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "lattice-server-test-"));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const modelDir = join(root, "store", ".lattice");
  const webDir = join(root, "dist", "web");
  mkdirSync(modelDir, { recursive: true });
  mkdirSync(webDir, { recursive: true });
  const file = join(modelDir, "ontology.ttl");
  writeFileSync(file, store);
  writeFileSync(join(webDir, "index.html"), "<title>Lattice</title>");
  return { root, modelDir, webDir, file };
}

async function listen({ modelDir, webDir, validator, cache, watch = false }) {
  const repository = new FileOntologyRepository({ modelDir });
  const { api, mcp, stop } = startListeners({
    hostname: "127.0.0.1", apiPort: 0, mcpPort: 0,
    repository, ...(watch ? { revisionSource: repository, pollIntervalMs: 15 } : {}),
    parser: new N3TurtleParser(),
    writer: new N3TurtleWriter(),
    validator, cache, project: "online store", webDir,
  });
  cleanup.push(() => stop({ force: true }));
  return { url: `http://127.0.0.1:${api.port}`, mcpUrl: `http://127.0.0.1:${mcp.port}` };
}

async function connect({ mcpUrl }) {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${mcpUrl}/mcp`)));
  cleanup.push(() => client.close());
  return client;
}

test("the canvas and tokenless MCP client see the same fresh projection on separate listeners", async () => {
  const project = fixture();
  const { url, mcpUrl } = await listen(project);
  expect(await (await fetch(url)).text()).toBe("<title>Lattice</title>");
  const client = await connect({ mcpUrl });
  const { tools } = await client.listTools();
  expect(tools.map(tool => tool.name)).toEqual(["read_ontology", "validate_ontology", "preview_ontology_change", "apply_ontology_change", "trace_scenario"]);
  expect(tools[4].annotations.readOnlyHint).toBe(true);
  expect(tools[2].annotations.readOnlyHint).toBe(true);
  expect(tools[3].annotations.destructiveHint).toBe(true);
  expect(tools[0].annotations.readOnlyHint).toBe(true);
  expect(tools[0].inputSchema.additionalProperties).toBe(false);
  const extraInput = await client.callTool({ name: "read_ontology", arguments: { project: "another" } });
  expect(extraInput.isError).toBe(true);
  for (const bytes of [store, Buffer.concat([store, Buffer.from("\r\n# new revision\r\n")])]) {
    writeFileSync(project.file, bytes);
    const response = await fetch(`${url}/api/model`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const view = await response.json();
    expect(view).toMatchObject({
      schemaVersion: 1, project: "online store", revision: createHash("sha256").update(bytes).digest("hex"),
      validation: "not-run",
    });
    expect(view.projection.classes.length).toBe(4);
    const result = await client.callTool({ name: "read_ontology", arguments: {} });
    expect(result.isError).toBe(false);
    const { latestValidation, ...read } = view;
    expect(latestValidation).toBeNull();
    expect(result.structuredContent).toEqual(read);
    expect(JSON.parse(result.content[0].text)).toEqual(read);
    expect(readFileSync(project.file)).toEqual(bytes);
    expect(readdirSync(project.modelDir)).toEqual(["ontology.ttl"]);
  }
});

test("model failures reach HTTP and MCP clients with the same public error", async () => {
  const project = fixture();
  const { url, mcpUrl } = await listen(project);
  const client = await connect({ mcpUrl });
  for (const [bytes, status, code] of [[Buffer.from("bad turtle"), 422, "INVALID_TURTLE"], [undefined, 404, "MODEL_MISSING"]]) {
    if (bytes) writeFileSync(project.file, bytes);
    else rmSync(project.file);
    const response = await fetch(`${url}/api/model`);
    expect(response.status).toBe(status);
    const data = await response.json();
    expect(data.error.code).toBe(code);
    const result = await client.callTool({ name: "read_ontology" });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toEqual(data);
    expect(JSON.parse(result.content[0].text)).toEqual(data);
  }
});

test("both listeners check Host and Origin and expose only their own routes", async () => {
  const { url, mcpUrl } = await listen(fixture());
  for (const headers of [{ Host: "example.com" }, { Origin: "https://example.com" }, { Origin: "http://localhost:9000" }]) {
    expect((await fetch(url + "/api/model", { headers })).status).toBe(403);
    expect((await fetch(mcpUrl + "/mcp", { method: "POST", headers })).status).toBe(403);
  }
  const forwarded = { Host: "localhost:7654", Origin: "http://localhost:7654" };
  expect((await fetch(url + "/api/model", { headers: forwarded })).status).toBe(200);
  for (const [endpoint, method, status, allow] of [
    [url + "/mcp", "GET", 404, null], [url + "/mcp", "POST", 405, "GET"],
    [url + "/api/model", "HEAD", 405, "GET"], [url + "/api/model", "PUT", 405, "GET"],
    [mcpUrl + "/mcp", "GET", 405, "POST"], [mcpUrl + "/mcp", "DELETE", 405, "POST"],
    [mcpUrl + "/mcp/", "GET", 404, null], [mcpUrl + "/api/model", "GET", 404, null],
    [mcpUrl + "/", "GET", 404, null],
  ]) {
    const response = await fetch(endpoint, { method });
    expect(response.status).toBe(status);
    expect(response.headers.get("allow")).toBe(allow);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
});

test("startup serves one project on two independent ports without generating credentials", async () => {
  const { root, modelDir } = fixture();
  const env = { ...process.env, LATTICE_MODEL_DIR: modelDir, LATTICE_PORT: "0", LATTICE_MCP_PORT: "0", TMPDIR: root };
  delete env.LATTICE_PROJECT_NAME;
  delete env.LATTICE_LISTEN_HOST;
  const child = spawn(process.execPath, [main], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  const exited = once(child, "exit");
  cleanup.push(async () => { child.kill(); await exited; });
  const [out] = await Promise.race([
    once(child.stdout, "data"),
    exited.then(([code]) => { throw new Error(`Lattice exited during startup (${code})`); }),
  ]);
  const [, url, mcpUrl] = /Canvas (http:\/\/127\.0\.0\.1:\d+)  MCP (http:\/\/127\.0\.0\.1:\d+)\/mcp/.exec(out);
  expect(mcpUrl).not.toEqual(url);
  const client = await connect({ mcpUrl });
  expect((await client.callTool({ name: "read_ontology" })).structuredContent.project).toBe("store");
  expect((await (await fetch(url + "/api/model")).json()).project).toBe("store");
  expect(readdirSync(root).sort()).toEqual(["dist", "store"]);
});

test("MCP validation checks the requested revision and keeps logical findings in the report", async () => {
  const project = fixture();
  const report = { profile: "passed", consistency: "failed", classSatisfiability: "not-run",
    findings: [{ code: "INCONSISTENT_ONTOLOGY" }] };
  const documents = [];
  const validator = { async check({ document }) { documents.push(document); return { ok: true, value: report }; } };
  const { url, mcpUrl } = await listen({ ...project, validator });
  const client = await connect({ mcpUrl });
  const revision = createHash("sha256").update(store).digest("hex");
  const check = expectedRevision => client.callTool({ name: "validate_ontology", arguments: { expectedRevision } });
  expect((await check("0".repeat(64))).structuredContent.error.code).toBe("REVISION_CONFLICT");
  expect((await check("invalid")).isError).toBe(true);
  expect(documents).toEqual([]);
  const completed = await check(revision);
  expect(completed.isError).toBe(false);
  expect(completed.structuredContent).toEqual({ project: "online store", revision, ...report });
  expect(documents).toEqual([store.toString()]);
  const model = async () => (await (await fetch(url + "/api/model")).json());
  const recorded = (await model()).latestValidation;
  expect(recorded).toMatchObject({ state: "completed", report, revision });
  await check("0".repeat(64));
  expect((await model()).latestValidation).toEqual(recorded);
  writeFileSync(project.file, store + "\n# new revision");
  expect((await model()).latestValidation).toBeNull();
});

test("a late report stays off the new revision; a timeout and retry reach the canvas", async () => {
  const project = fixture();
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const passed = { profile: "passed", consistency: "passed", classSatisfiability: "passed", findings: [], unsatisfiableClasses: [] };
  let answer = finish.promise;
  const validator = { async check() { started.resolve(); return answer; } };
  const { url, mcpUrl } = await listen({ ...project, validator });
  const client = await connect({ mcpUrl });
  const check = () => client.callTool({ name: "validate_ontology", arguments: {} });
  const model = async () => (await (await fetch(url + "/api/model")).json());
  const late = check();
  await started.promise;
  writeFileSync(project.file, store + "\n# changed during check");
  finish.resolve({ ok: true, value: passed });
  await late;
  expect((await model()).latestValidation).toBeNull();
  answer = { ok: false, error: new LatticeError({ code: "VALIDATOR_TIMEOUT" }) };
  expect((await check()).isError).toBe(true);
  const timedOut = await model();
  expect(timedOut.latestValidation).toMatchObject({
    state: "failed", error: { code: "VALIDATOR_TIMEOUT" }, revision: timedOut.revision,
  });
  answer = { ok: true, value: passed };
  await check();
  const done = await model();
  expect(done.latestValidation).toMatchObject({ state: "completed", revision: timedOut.revision, report: passed });
  expect(done.latestValidation.checkId).not.toEqual(timedOut.latestValidation.checkId);
});

const ns = "https://example.com/store#";
const add = { kind: "addSubclass", iri: ns + "Audiobook", parentIri: ns + "DigitalProduct" };
const reason = 'A "download" line.\n<urn:other> a <urn:Injected> .';
const passed = { profile: "passed", consistency: "passed", classSatisfiability: "passed", findings: [], unsatisfiableClasses: [] };

const repair = { kind: "removeSubclassOf", iri: ns + "Ebook", parentIri: ns + "PhysicalProduct" };
const impossible = {
  profile: "passed", consistency: "passed", classSatisfiability: "failed", unsatisfiableClasses: [repair.iri],
  findings: [{ code: "UNSATISFIABLE_CLASS", iri: repair.iri }],
};

const product = ns + "Product";
const digital = ns + "DigitalProduct";
const physical = ns + "PhysicalProduct";
const ebook = ns + "Ebook";
const pair = { kind: "addDisjointWith", iri: digital, otherIri: physical };

async function waitForCheck({ url, state }) {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const model = await (await fetch(url + "/api/model")).json();
    if (model.latestValidation?.state === state) {
      expect(model.latestValidation.revision).toBe(model.revision);
      return model.latestValidation;
    }
    await Bun.sleep(10);
  }
  throw new Error(`No ${state} validation on the displayed revision`);
}

test("restart restores only the current saved calculation, previews skip the cache and apply revalidates", async () => {
  const project = fixture();
  const cache = new FileValidationCache(project);
  const file = join(project.modelDir, ".validation-cache.json");
  const revision = createHash("sha256").update(store).digest("hex");
  const report = { ...passed, inferences: { subclassEdges: [{ child: ebook, parent: product }], disjointPairs: [],
    equivalentPairs: [], individualTypes: [], objectAssertions: [], truncated: false } };
  const documents = [];
  const validator = { async check({ document }) {
    documents.push(document);
    return { ok: true, value: report };
  } };
  expect((await cache.save({ revision, report })).ok).toBe(true);
  const bytes = readFileSync(file);
  const { url, mcpUrl } = await listen({ ...project, validator, cache, watch: true });
  const restored = await waitForCheck({ url, state: "completed" });
  expect(restored.report).toEqual(report);
  expect(documents).toHaveLength(0);
  const client = await connect({ mcpUrl });
  const call = async (name, args = {}) => (await client.callTool({ name, arguments: args })).structuredContent;
  expect((await call("read_ontology")).report).toEqual(report);
  expect((await call("validate_ontology")).revision).toBe(revision);
  expect(readFileSync(file)).toEqual(bytes);
  const args = { expectedRevision: revision, reason: "A real book", change: { kind: "batch", changes: [
    { kind: "addIndividual", iri: ns + "book" }, { kind: "addType", iri: ns + "book", classIri: ebook },
  ] } };
  const preview = await call("preview_ontology_change", args);
  expect(preview.canApply).toBe(true);
  expect(readFileSync(file)).toEqual(bytes);
  expect(readFileSync(project.file)).toEqual(store);
  const result = await call("apply_ontology_change", { ...args, expectedCandidateRevision: preview.candidateRevision });
  expect(result.revision).toBe(preview.candidateRevision);
  expect(documents).toEqual([store.toString(), readFileSync(project.file, "utf8"), readFileSync(project.file, "utf8")]);
  expect((await cache.load({ revision })).value).toBeNull();
  expect((await cache.load(result)).value).toEqual(report);
  const canvas = await (await fetch(url + "/api/model")).json();
  expect(canvas.projection.individuals).toEqual([ns + "book"]);
  expect(canvas.latestValidation.revision).toBe(result.revision);
});

test("truncated, outdated or modified cache entries force a new automatic check", async () => {
  const project = fixture();
  const cache = new FileValidationCache(project);
  const file = join(project.modelDir, ".validation-cache.json");
  const revision = createHash("sha256").update(store).digest("hex");
  const report = { profile: "passed", consistency: "failed", classSatisfiability: "not-run",
    findings: [{ code: "INCONSISTENT_ONTOLOGY", axioms: ["Example premise"] }] };
  expect((await cache.save({ revision, report })).ok).toBe(true);
  const text = readFileSync(file, "utf8");
  for (const broken of [text.slice(0, 15), text.replace("lattice-v", "obsolete-v"), text.replace("Example", "Modified")]) {
    writeFileSync(file, broken);
    expect(await cache.load({ revision })).toEqual({ ok: true, value: null });
  }
  let checks = 0;
  const validator = { async check() {
    checks++;
    return { ok: false, error: new LatticeError({ code: "VALIDATOR_TIMEOUT" }) };
  } };
  const before = readFileSync(file);
  const { url } = await listen({ ...project, validator, cache, watch: true });
  expect((await waitForCheck({ url, state: "failed" })).error.code).toBe("VALIDATOR_TIMEOUT");
  expect(checks).toBe(1);
  expect(readFileSync(file)).toEqual(before);
  expect(readFileSync(project.file)).toEqual(store);
});

test("startup checks the saved file without a client, coalesces edits and discards a late result", async () => {
  const project = fixture();
  const started = Promise.withResolvers();
  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  const documents = [];
  const validator = { async check({ document }) {
    documents.push(document);
    started.resolve();
    return documents.length === 1 ? first.promise : second.promise;
  } };
  const { url } = await listen({ ...project, validator, watch: true });
  await started.promise;
  expect(documents).toEqual([store.toString()]);
  const checking = await waitForCheck({ url, state: "validating" });
  writeFileSync(project.file, store + "\n# intermediate");
  await Bun.sleep(40);
  const latest = store + "\n# final";
  writeFileSync(project.file, latest);
  first.resolve({ ok: true, value: impossible });
  const next = await waitForCheck({ url, state: "validating" });
  expect(next.revision).not.toBe(checking.revision);
  expect(documents).toEqual([store.toString(), latest]);
  second.resolve({ ok: true, value: passed });
  const done = await waitForCheck({ url, state: "completed" });
  expect(done.report).toEqual(passed);
  expect(done.checkId).not.toEqual(next.checkId);
  writeFileSync(project.file, latest);
  await Bun.sleep(65);
  expect(documents).toHaveLength(2);
  expect(readFileSync(project.file, "utf8")).toBe(latest);
});

test("automatic checks recover after missing input, retry a busy runner and retain failures until retry or edit", async () => {
  const project = fixture();
  rmSync(project.file);
  let calls = 0;
  const validator = { async check() {
    calls++;
    if (calls === 1) return { ok: false, error: new LatticeError({ code: "VALIDATOR_BUSY" }) };
    if (calls === 2) return { ok: false, error: new LatticeError({ code: "IMPORTS_DISABLED" }) };
    return { ok: true, value: passed };
  } };
  const { url } = await listen({ ...project, validator, watch: true });
  expect((await fetch(url + "/api/model")).status).toBe(404);
  writeFileSync(project.file, store + ":Store owl:imports <https://example.invalid/> .");
  const failed = await waitForCheck({ url, state: "failed" });
  expect(failed.error.code).toBe("IMPORTS_DISABLED");
  await Bun.sleep(60);
  expect(calls).toBe(2);
  writeFileSync(project.file, store);
  expect((await waitForCheck({ url, state: "completed" })).report).toEqual(passed);
  expect(calls).toBe(3);
});

test("a crashed automatic check stays failed until an explicit validation retries it", async () => {
  const project = fixture();
  let calls = 0;
  const validator = { async check() {
    if (++calls === 1) throw new Error("private runner details");
    return { ok: true, value: passed };
  } };
  const { url, mcpUrl } = await listen({ ...project, validator, watch: true });
  const failed = await waitForCheck({ url, state: "failed" });
  expect(failed.error.code).toBe("VALIDATOR_FAILED");
  expect(failed.error.message).not.toContain("private");
  await Bun.sleep(55);
  expect(calls).toBe(1);
  const client = await connect({ mcpUrl });
  const result = await client.callTool({ name: "validate_ontology", arguments: { expectedRevision: failed.revision } });
  expect(result.isError).toBe(false);
  expect((await waitForCheck({ url, state: "completed" })).report).toEqual(passed);
  expect(calls).toBe(2);
});

test("MCP rules round trip via Turtle, reuse the exact preview and expose the saved inferences only", async () => {
  const project = fixture();
  const source = store + `
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
:related a owl:ObjectProperty ; rdfs:domain :Product ; rdfs:range :Product .
:back a owl:ObjectProperty ; rdfs:domain :Product ; rdfs:range :Product .
:price a owl:DatatypeProperty ; rdfs:domain :Product ; rdfs:range xsd:decimal .
# keep all preceding bytes and comments
`;
  writeFileSync(project.file, source);
  const inferences = { subclassEdges: [{ child: ebook, parent: product }], disjointPairs: [[ebook, physical]],
    equivalentPairs: [], individualTypes: [], objectAssertions: [], truncated: false };
  const validator = { async check() { return { ok: true, value: { ...passed, inferences } }; } };
  const { url, mcpUrl } = await listen({ ...project, validator });
  const client = await connect({ mcpUrl });
  const send = ({ name, args = {} }) => client.callTool({ name, arguments: args });
  const read = async () => (await send({ name: "read_ontology" })).structuredContent;
  const related = ns + "related", price = ns + "price", decimal = "http://www.w3.org/2001/XMLSchema#decimal";
  const inverse = { kind: "addInverseOf", iri: related, inverseIri: ns + "back" };
  const restrict = ({ restriction, propertyIri = related }) => ({ kind: "addRestriction", iri: ebook, propertyIri, restriction });
  const rules = [
    inverse,
    restrict({ restriction: { kind: "min", count: 1 } }),
    restrict({ restriction: { kind: "max", count: 2, targetIri: digital } }),
    restrict({ restriction: { kind: "exact", count: 1, targetIri: decimal }, propertyIri: price }),
    restrict({ restriction: { kind: "someValuesFrom", targetIri: digital } }),
    restrict({ restriction: { kind: "allValuesFrom", targetIri: decimal }, propertyIri: price }),
    restrict({ restriction: { kind: "hasValue", value: { kind: "iri", value: ns + "book" } } }),
    { ...restrict({ restriction: { kind: "hasValue", value: { kind: "literal", value: "0.00", datatypeIri: decimal } }, propertyIri: price }), equivalent: true },
    { kind: "defineClassExpression", iri: product, operator: "unionOf", memberIris: [digital, physical] },
    { kind: "defineClassExpression", iri: ebook, operator: "intersectionOf", memberIris: [product, digital] },
  ];
  for (const change of rules) {
    const before = await read();
    const bytes = readFileSync(project.file, "utf8");
    const args = { expectedRevision: before.revision, change, reason };
    const preview = await send({ name: "preview_ontology_change", args });
    expect(preview.isError).toBe(false);
    expect(await read()).toEqual(before);
    expect(readFileSync(project.file, "utf8")).toBe(bytes);
    const expectedCandidateRevision = preview.structuredContent.candidateRevision;
    const applied = await send({ name: "apply_ontology_change", args: { ...args, expectedCandidateRevision } });
    expect(applied.structuredContent.revision).toBe(expectedCandidateRevision);
    const after = await read();
    expect(after.projection.rules).toContainEqual(change);
    expect(after.projection.ruleDecisions).toContainEqual({ rule: change, reason });
    expect(after.coverageWarnings).toEqual([]);
    expect(after.report.inferences).toEqual(inferences);
    const model = await (await fetch(url + "/api/model")).json();
    expect(after.report).toEqual(model.latestValidation.report);
    expect(after.projection).toEqual(model.projection);
    expect(readFileSync(project.file, "utf8").startsWith(bytes)).toBe(true);
  }
  const expectedRevision = (await read()).revision;
  const saved = readFileSync(project.file, "utf8");
  for (const change of [
    { ...inverse, iri: inverse.inverseIri, inverseIri: related }, { ...inverse, inverseIri: price }, { ...inverse, inverseIri: related },
    rules[1], { ...rules[8], memberIris: [physical, digital] }, { ...rules[1], propertyIri: ns + "missing" },
    restrict({ restriction: { kind: "min", count: -1 } }), restrict({ restriction: { kind: "exact", count: 1.5 } }),
    restrict({ restriction: { kind: "someValuesFrom", targetIri: decimal } }),
    restrict({ restriction: { kind: "allValuesFrom", targetIri: product }, propertyIri: price }),
    { ...rules[8], memberIris: [digital, digital] },
  ]) {
    expect((await send({ name: "apply_ontology_change", args: { change, reason, expectedRevision } })).isError).toBe(true);
    expect(readFileSync(project.file, "utf8")).toBe(saved);
  }
  writeFileSync(project.file, saved + "\n# new revision");
  expect((await read()).report).toBeUndefined();
});

test("MCP builds the store from empty Turtle, previews each edit and can remove a reversed disjoint pair", async () => {
  const project = fixture();
  writeFileSync(project.file, "");
  const documents = [];
  const validator = { async check({ document }) { documents.push(document); return { ok: true, value: passed }; } };
  const { url, mcpUrl } = await listen({ ...project, validator });
  const client = await connect({ mcpUrl });
  const read = async () => (await client.callTool({ name: "read_ontology", arguments: {} })).structuredContent;
  const applyReviewed = async ({ change }) => {
    const original = readFileSync(project.file);
    const expectedRevision = (await read()).revision;
    const proposal = { change, reason, expectedRevision };
    const preview = await client.callTool({ name: "preview_ontology_change", arguments: proposal });
    expect(preview.isError).toBe(false);
    expect(preview.structuredContent).toMatchObject({ change, reason, baseRevision: expectedRevision, canApply: true });
    expect(readFileSync(project.file)).toEqual(original);
    const { candidateRevision, diff } = preview.structuredContent;
    const applied = await client.callTool({ name: "apply_ontology_change", arguments: {
      ...proposal, expectedCandidateRevision: candidateRevision,
    } });
    expect(applied.isError).toBe(false);
    expect(applied.structuredContent.revision).toBe(candidateRevision);
    const bytes = readFileSync(project.file);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(candidateRevision);
    expect(documents.slice(-2)).toEqual([bytes.toString(), bytes.toString()]);
    return diff;
  };

  for (const iri of [product, digital, physical, ebook]) {
    const diff = await applyReviewed({ change: { kind: "addClass", iri } });
    expect(diff.added).toContainEqual({ subject: iri, predicate: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
      object: { kind: "iri", value: "http://www.w3.org/2002/07/owl#Class" } });
  }
  for (const [iri, parentIri] of [[digital, product], [physical, product], [ebook, digital]]) {
    await applyReviewed({ change: { kind: "addSubclassOf", iri, parentIri } });
  }
  const asserted = { subject: digital, predicate: "http://www.w3.org/2002/07/owl#disjointWith", object: { kind: "iri", value: physical } };
  const added = await applyReviewed({ change: pair });
  expect(added.added).toContainEqual(asserted);
  const model = await read();
  expect(model.coverageWarnings).toEqual([]);
  expect(model.projection.classes).toEqual([digital, ebook, physical, product]);
  expect(model.projection.subclassEdges).toEqual([
    { child: digital, parent: product }, { child: ebook, parent: digital }, { child: physical, parent: product },
  ]);
  expect(model.projection.disjointPairs).toEqual([[digital, physical]]);
  expect(model.projection.classDecisions).toEqual([product, digital, physical, ebook].map(iri => ({ iri, reason })));
  expect(model.projection.relationshipDecisions).toContainEqual({ kind: "addSubclassOf", iri: ebook, parentIri: digital, reason });
  expect(model.projection.relationshipDecisions).toContainEqual({ ...pair, reason });
  expect((await (await fetch(url + "/api/model")).json()).projection).toEqual(model.projection);

  const change = { kind: "removeDisjointWith", iri: physical, otherIri: digital };
  const removed = await applyReviewed({ change });
  expect(removed.removed).toEqual([asserted]);
  const after = await read();
  expect(after.projection.disjointPairs).toEqual([]);
  expect(after.projection.subclassEdges).toEqual(model.projection.subclassEdges);
  expect(after.projection.relationshipDecisions.at(-1)).toEqual({ ...change, reason });
  expect(after.coverageWarnings).toEqual([]);
  expect(readdirSync(project.modelDir)).toEqual(["ontology.ttl"]);
});

test("disjoint removal clears every explicit orientation and preserves other assertions, comments and bytes", async () => {
  const project = fixture();
  const other = ':Ebook rdfs:label "Keep me" . # keep this too\r\n';
  const original = "\uFEFF" + store.toString().replaceAll("\n", "\r\n") + other
    + ":PhysicalProduct owl:disjointWith :DigitalProduct, :DigitalProduct . # reverse\r\n";
  writeFileSync(project.file, original);
  const validator = { async check() { return { ok: true, value: passed }; } };
  const client = await connect(await listen({ ...project, validator }));
  const proposal = {
    expectedRevision: createHash("sha256").update(original).digest("hex"),
    change: { ...pair, kind: "removeDisjointWith" }, reason,
  };
  const preview = await client.callTool({ name: "preview_ontology_change", arguments: proposal });
  expect(preview.structuredContent.diff.removed.map(item => item.subject).sort()).toEqual([digital, physical]);
  expect(readFileSync(project.file, "utf8")).toBe(original);
  const result = await client.callTool({ name: "apply_ontology_change", arguments: proposal });
  expect(result.isError).toBe(false);
  const document = readFileSync(project.file, "utf8");
  expect(document.startsWith("\uFEFF@prefix")).toBe(true);
  expect(document).toContain(other + "# reverse\r\n");
  const { projection } = (await client.callTool({ name: "read_ontology" })).structuredContent;
  expect(projection.disjointPairs).toEqual([]);
  expect(projection.subclassEdges).toHaveLength(3);
});

test("invalid classes and relationships fail before validation and preserve the original file", async () => {
  const project = fixture();
  let calls = 0;
  const validator = { async check() { calls++; return { ok: true, value: passed }; } };
  const client = await connect(await listen({ ...project, validator }));
  const expectedRevision = createHash("sha256").update(store).digest("hex");
  for (const [change, code] of [
    [{ kind: "addClass", iri: product }, "IRI_IN_USE"],
    [{ kind: "addClass", iri: "urn:lattice:reserved" }, "IRI_IN_USE"],
    [{ kind: "addSubclassOf", iri: ebook, parentIri: digital }, "SUBCLASS_ALREADY_ASSERTED"],
    [{ kind: "addSubclassOf", iri: ebook, parentIri: ebook }, "SAME_CLASS"],
    [{ kind: "addSubclassOf", iri: ns + "Missing", parentIri: product }, "UNKNOWN_CLASS"],
    [{ kind: "addSubclassOf", iri: ebook, parentIri: ns + "Missing" }, "UNKNOWN_CLASS"],
    [{ ...pair, iri: physical, otherIri: digital }, "DISJOINT_ALREADY_ASSERTED"],
    [{ ...pair, otherIri: digital }, "SAME_CLASS"],
    [{ ...pair, otherIri: ns + "Missing" }, "UNKNOWN_CLASS"],
    [{ kind: "removeDisjointWith", iri: ebook, otherIri: physical }, "DISJOINT_NOT_ASSERTED"],
  ]) {
    for (const name of ["preview_ontology_change", "apply_ontology_change"]) {
      const result = await client.callTool({ name, arguments: { expectedRevision, change, reason } });
      expect(result.structuredContent.error.code).toBe(code);
    }
  }
  for (const change of [
    { kind: "addClass", iri: "relative" }, { kind: "addClass", iri: ns + "A", parentIri: product },
    { kind: "addSubclassOf", iri: digital }, { ...pair, otherIri: "bad" }, { kind: "removeDisjointWith", iri: physical },
  ]) {
    expect((await client.callTool({ name: "preview_ontology_change", arguments: { expectedRevision, change, reason } })).isError).toBe(true);
  }
  expect(calls).toBe(0);
  expect(readFileSync(project.file)).toEqual(store);
});

test("object properties keep their IRI and reason through preview, HermiT input, MCP reads and the canvas", async () => {
  const project = fixture();
  const original = store + ':Customer a owl:Class .\n:Order a owl:Class .\n# keep this comment\n';
  writeFileSync(project.file, original);
  const documents = [];
  const validator = { async check({ document }) { documents.push(document); return { ok: true, value: passed }; } };
  const { url, mcpUrl } = await listen({ ...project, validator });
  const client = await connect({ mcpUrl });
  const model = async () => (await (await fetch(url + "/api/model")).json());
  const before = await model();
  const property = { iri: ns + "places", domainIri: ns + "Customer", rangeIri: ns + "Order" };
  const change = { kind: "defineObjectProperty", ...property };
  const proposal = { change, reason, expectedRevision: before.revision };
  const preview = await client.callTool({ name: "preview_ontology_change", arguments: proposal });
  expect(preview.isError).toBe(false);
  const { diff, candidateRevision, canApply } = preview.structuredContent;
  expect(canApply).toBe(true);
  expect(diff.removed).toEqual([]);
  expect(diff.added.filter(item => item.subject === property.iri).map(item => item.predicate)).toEqual([
    "http://www.w3.org/1999/02/22-rdf-syntax-ns#type", "http://www.w3.org/2000/01/rdf-schema#domain",
    "http://www.w3.org/2000/01/rdf-schema#range", "urn:lattice:propertyReason",
  ]);
  expect(readFileSync(project.file, "utf8")).toBe(original);
  expect(await model()).toEqual(before);
  const saved = await client.callTool({ name: "apply_ontology_change", arguments: {
    ...proposal, expectedCandidateRevision: candidateRevision,
  } });
  expect(saved.structuredContent).toMatchObject({ change, reason, revision: candidateRevision, report: passed });
  const bytes = readFileSync(project.file, "utf8");
  expect(bytes.startsWith(original)).toBe(true);
  expect(documents).toEqual([bytes, bytes]);
  expect(createHash("sha256").update(bytes).digest("hex")).toBe(candidateRevision);
  const after = await model();
  expect(after.projection.classes).toEqual(before.projection.classes);
  expect(after.projection.objectProperties).toEqual([property]);
  expect(after.projection.propertyDecisions).toEqual([{ iri: property.iri, reason }]);
  expect(after.projection.classDecisions).toBeUndefined();
  expect(after.coverageWarnings).toEqual([]);
  expect(after.latestValidation).toMatchObject({ revision: candidateRevision, report: passed });
  expect((await client.callTool({ name: "read_ontology" })).structuredContent.projection).toEqual(after.projection);
  const again = await client.callTool({ name: "apply_ontology_change", arguments: { ...proposal, expectedRevision: candidateRevision } });
  expect(again.structuredContent.error.code).toBe("IRI_IN_USE");
  expect(readFileSync(project.file, "utf8")).toBe(bytes);
});

test("data property preview, save and automatic validation agree on one revision and preserve external assertions", async () => {
  const project = fixture();
  const original = store + ':related a owl:ObjectProperty ; rdfs:domain :Product ; rdfs:range :Product .\n# external comment\n';
  writeFileSync(project.file, original);
  const documents = [];
  const validator = { async check({ document }) { documents.push(document); return { ok: true, value: passed }; } };
  const { url, mcpUrl } = await listen({ ...project, validator, watch: true });
  const client = await connect({ mcpUrl });
  const model = async () => (await (await fetch(url + "/api/model")).json());
  const before = await waitForCheck({ url, state: "completed" });
  const property = { iri: ns + "price", domainIri: product, datatypeIri: "http://www.w3.org/2001/XMLSchema#decimal" };
  const change = { kind: "defineDataProperty", ...property };
  const proposal = { change, reason, expectedRevision: before.revision };
  const invoke = (name, args) => client.callTool({ name, arguments: args });
  for (const fields of [
    { domainIri: ns + "Missing" }, { iri: ns + "related" }, { iri: product },
    { datatypeIri: product }, { datatypeIri: "xsd:decimal" }, { datatypeIri: null }, { rangeIri: product },
  ]) {
    const rejected = await invoke("preview_ontology_change", { ...proposal, change: { ...change, ...fields } });
    expect(rejected.isError).toBe(true);
  }
  expect(documents).toEqual([original]);
  const preview = await invoke("preview_ontology_change", proposal);
  expect(preview.isError).toBe(false);
  const { candidateRevision, diff } = preview.structuredContent;
  expect(diff.added.filter(item => item.subject === property.iri).map(item => item.object.value)).toEqual([
    "http://www.w3.org/2002/07/owl#DatatypeProperty", product, property.datatypeIri, reason,
  ]);
  expect(readFileSync(project.file, "utf8")).toBe(original);
  expect((await model()).latestValidation).toEqual(before);
  const result = await invoke("apply_ontology_change", { ...proposal, expectedCandidateRevision: candidateRevision });
  expect(result.structuredContent).toMatchObject({ change, reason, revision: candidateRevision, report: passed });
  const bytes = readFileSync(project.file, "utf8");
  expect(bytes.startsWith(original)).toBe(true);
  expect(createHash("sha256").update(bytes).digest("hex")).toBe(candidateRevision);
  const saved = await model();
  expect(saved.projection.dataProperties).toEqual([property]);
  expect(saved.projection.propertyDecisions).toEqual([{ iri: property.iri, reason }]);
  expect(saved.projection.objectProperties).toHaveLength(1);
  expect(saved.projection.classes).toHaveLength(4);
  expect(saved.coverageWarnings).toEqual([]);
  expect((await invoke("read_ontology", {})).structuredContent.projection).toEqual(saved.projection);
  await Bun.sleep(75);
  expect((await model()).latestValidation).toEqual(saved.latestValidation);
  expect(documents).toEqual([original, bytes, bytes]);
  const duplicate = await invoke("apply_ontology_change", { ...proposal, expectedRevision: candidateRevision });
  expect(duplicate.structuredContent.error.code).toBe("IRI_IN_USE");
  expect(readFileSync(project.file, "utf8")).toBe(bytes);
});

test("object property edits reject collisions, invalid input and unknown endpoints before validation", async () => {
  const project = fixture();
  const source = store + ':Ebook :existing "text" .\n';
  writeFileSync(project.file, source);
  let calls = 0;
  const validator = { async check() { calls++; return { ok: true, value: passed }; } };
  const client = await connect(await listen({ ...project, validator }));
  const expectedRevision = createHash("sha256").update(source).digest("hex");
  const change = { kind: "defineObjectProperty", iri: ns + "references", domainIri: ebook, rangeIri: product };
  for (const [fields, code] of [
    [{ iri: product }, "IRI_IN_USE"], [{ iri: ns + "existing" }, "IRI_IN_USE"], [{ iri: "urn:lattice:x" }, "IRI_IN_USE"],
    [{ domainIri: ns + "Missing" }, "UNKNOWN_CLASS"], [{ rangeIri: ns + "Missing" }, "UNKNOWN_CLASS"],
    [{ iri: "relative" }], [{ rangeIri: null }], [{ domainIri: "Customer" }], [{ extra: true }],
  ]) {
    const result = await client.callTool({ name: "preview_ontology_change", arguments: {
      expectedRevision, change: { ...change, ...fields }, reason,
    } });
    expect(result.isError).toBe(true);
    if (code) expect(result.structuredContent.error.code).toBe(code);
  }
  expect(calls).toBe(0);
  expect(readFileSync(project.file, "utf8")).toBe(source);
});

test("preview keeps the Ebook warning visible until MCP saves the same validated repair", async () => {
  const project = fixture();
  const original = store + ":Ebook rdfs:subClassOf :PhysicalProduct .\n";
  writeFileSync(project.file, original);
  const documents = [];
  const validator = { async check({ document }) {
    documents.push(document);
    return { ok: true, value: document === original ? impossible : passed };
  } };
  const { url, mcpUrl } = await listen({ ...project, validator });
  const client = await connect({ mcpUrl });
  const model = async () => (await (await fetch(url + "/api/model")).json());
  const expectedRevision = (await model()).revision;
  await client.callTool({ name: "validate_ontology", arguments: { expectedRevision } });
  const before = await model();
  expect(before.latestValidation.report).toEqual(impossible);

  const proposal = { expectedRevision, change: repair, reason };
  const preview = await client.callTool({ name: "preview_ontology_change", arguments: proposal });
  expect(preview.isError).toBe(false);
  const candidateRevision = createHash("sha256").update(documents[1]).digest("hex");
  expect(preview.structuredContent).toMatchObject({
    project: "online store", baseRevision: expectedRevision, candidateRevision, change: repair,
    reason, canApply: true, report: passed,
  });
  const { diff } = preview.structuredContent;
  expect(diff.removed).toEqual([{ subject: repair.iri, predicate: "http://www.w3.org/2000/01/rdf-schema#subClassOf",
    object: { kind: "iri", value: repair.parentIri } }]);
  expect(diff.added.map(assertion => assertion.predicate)).toContain("urn:lattice:removedSubclassOf");
  expect(preview.structuredContent.document).toBeUndefined();
  expect(await model()).toEqual(before);
  expect(readFileSync(project.file, "utf8")).toBe(original);
  expect(readdirSync(project.modelDir)).toEqual(["ontology.ttl"]);

  const command = { ...proposal, expectedCandidateRevision: candidateRevision };
  const changed = await client.callTool({ name: "apply_ontology_change", arguments: { ...command, reason: "Changed" } });
  expect(changed.structuredContent.error.code).toBe("PREVIEW_MISMATCH");
  expect(documents).toHaveLength(2);
  expect(await model()).toEqual(before);
  const applied = await client.callTool({ name: "apply_ontology_change", arguments: command });
  expect(applied.structuredContent).toMatchObject({ revision: candidateRevision, report: passed, change: repair, reason });
  const saved = readFileSync(project.file, "utf8");
  expect(documents).toEqual([original, saved, saved]);
  expect(saved.startsWith(store.toString())).toBe(true);
  const after = await model();
  expect(after.latestValidation).toMatchObject({ revision: candidateRevision, report: passed });
  expect(after.projection.classes).toEqual(before.projection.classes);
  expect(after.projection.disjointPairs).toEqual(before.projection.disjointPairs);
  expect(after.projection.subclassEdges).toEqual(before.projection.subclassEdges.filter(
    edge => edge.child !== repair.iri || edge.parent !== repair.parentIri));
  expect(after.projection.classDecisions).toBeUndefined();
  expect(after.projection.subclassRemovals).toEqual([{ iri: repair.iri, parentIri: repair.parentIri, reason }]);
  expect(after.coverageWarnings).toEqual([]);
  expect(readdirSync(project.modelDir)).toEqual(["ontology.ttl"]);
});

test("failed validation is a preview result while timeout, stale revisions and unsafe removals are errors", async () => {
  const project = fixture();
  let answer = { ok: true, value: impossible };
  let calls = 0;
  const validator = { async check() { calls++; return answer; } };
  const { url, mcpUrl } = await listen({ ...project, validator });
  const client = await connect({ mcpUrl });
  const expectedRevision = createHash("sha256").update(store).digest("hex");
  const preview = change => client.callTool({ name: "preview_ontology_change", arguments: { expectedRevision, change, reason } });
  for (const change of [repair, { ...repair, parentIri: ns + "Product" }]) {
    expect((await preview(change)).structuredContent.error.code).toBe("SUBCLASS_NOT_ASSERTED");
  }
  expect(calls).toBe(0);
  const blocked = await preview(add);
  expect(blocked.isError).toBe(false);
  expect(blocked.structuredContent).toMatchObject({ canApply: false, report: impossible, diff: { removed: [] } });
  const command = { expectedRevision, change: add, reason, expectedCandidateRevision: blocked.structuredContent.candidateRevision };
  const rejected = await client.callTool({ name: "apply_ontology_change", arguments: command });
  expect(rejected.structuredContent.error).toMatchObject({ code: "CHANGE_REJECTED", report: impossible });
  answer = { ok: false, error: new LatticeError({ code: "VALIDATOR_TIMEOUT" }) };
  expect((await preview(add)).structuredContent.error.code).toBe("VALIDATOR_TIMEOUT");
  expect((await (await fetch(url + "/api/model")).json()).latestValidation).toBeNull();
  expect(readFileSync(project.file)).toEqual(store);

  answer = { ok: true, value: passed };
  const aggregate = { kind: "defineAggregate", context: "Catalog", name: "Book", rootIri: repair.iri, invariants: ["A rule"] };
  const valid = await preview(aggregate);
  expect(valid.structuredContent).toMatchObject({ canApply: true, report: passed, change: aggregate });
  const external = store + ":Extra rdfs:subClassOf :Ebook .\n";
  writeFileSync(project.file, external);
  expect((await preview(add)).structuredContent.error.code).toBe("REVISION_CONFLICT");
  const stale = await client.callTool({ name: "apply_ontology_change", arguments: {
    expectedRevision, change: aggregate, reason, expectedCandidateRevision: valid.structuredContent.candidateRevision,
  } });
  expect(stale.structuredContent.error.code).toBe("REVISION_CONFLICT");
  const unsafe = await client.callTool({ name: "preview_ontology_change", arguments: {
    expectedRevision: createHash("sha256").update(external).digest("hex"), reason,
    change: { kind: "removeSubclassOf", iri: ns + "Extra", parentIri: repair.iri },
  } });
  expect(unsafe.structuredContent.error.code).toBe("UNSUPPORTED_EDIT");
  expect(calls).toBe(4);
  expect(readFileSync(project.file, "utf8")).toBe(external);
});

test("only MCP can save a validated subclass and explicit aggregate, with reasons and matching canvas reports", async () => {
  const project = fixture();
  const original = "\uFEFF" + store.toString().replaceAll("\n", "\r\n") + ':Ebook rdfs:label "Book" . # keep this';
  writeFileSync(project.file, original);
  const documents = [];
  const validator = { async check({ document }) { documents.push(document); return { ok: true, value: passed }; } };
  const { url, mcpUrl } = await listen({ ...project, validator });
  const client = await connect({ mcpUrl });
  const model = async () => (await (await fetch(url + "/api/model")).json());
  const apply = (change, expectedRevision) => client.callTool({ name: "apply_ontology_change", arguments: { expectedRevision, change, reason } });
  const initial = await model();
  const result = await apply(add, initial.revision);
  expect(result.isError).toBe(false);
  const bytes = readFileSync(project.file, "utf8");
  expect(bytes.startsWith(original)).toBe(true);
  expect(documents).toEqual([bytes]);
  const revision = createHash("sha256").update(bytes).digest("hex");
  expect(result.structuredContent).toEqual({ project: "online store", revision, change: add, reason, report: passed });
  const updated = await model();
  expect(updated.latestValidation).toMatchObject({ state: "completed", report: passed, revision });
  expect(updated.projection.classes).toHaveLength(5);
  expect(updated.projection.subclassEdges).toContainEqual({ child: add.iri, parent: add.parentIri });
  expect(updated.projection.classDecisions).toEqual([{ iri: add.iri, reason }]);
  expect(updated.coverageWarnings).toHaveLength(1);
  expect((await apply(add, initial.revision)).structuredContent.error.code).toBe("REVISION_CONFLICT");
  expect((await apply(add, revision)).structuredContent.error.code).toBe("IRI_IN_USE");
  expect(documents).toHaveLength(1);
  expect(readFileSync(project.file, "utf8")).toBe(bytes);

  const aggregate = { context: "Catalog", name: "Publication", rootIri: add.iri, invariants: ["A published title has a narrator."] };
  const definition = { kind: "defineAggregate", ...aggregate };
  const changed = await apply(definition, revision);
  expect(changed.isError).toBe(false);
  const saved = await model();
  expect(saved.projection.aggregates).toEqual([{ ...aggregate, reason }]);
  expect(saved.projection.classDecisions).toEqual(updated.projection.classDecisions);
  expect(saved.projection.classes).toEqual(updated.projection.classes);
  expect(saved.latestValidation.revision).toBe(changed.structuredContent.revision);
  expect((await apply(definition, saved.revision)).structuredContent.error.code).toBe("DUPLICATE_AGGREGATE");
  expect(readFileSync(project.file, "utf8")).toBe(documents[1]);
  expect(readdirSync(project.modelDir)).toEqual(["ontology.ttl"]);
});

test("rejected, invalid and stale candidates leave the original bytes and canvas report intact", async () => {
  const project = fixture();
  const report = { profile: "passed", consistency: "failed", classSatisfiability: "not-run",
    findings: [{ code: "INCONSISTENT_ONTOLOGY" }] };
  let calls = 0;
  const validator = { async check() {
    calls++;
    if (calls === 1) return { ok: true, value: report };
    if (calls === 2) return { ok: false, error: new LatticeError({ code: "VALIDATOR_TIMEOUT" }) };
    writeFileSync(project.file, store + "\n# external edit");
    return { ok: true, value: passed };
  } };
  const { url, mcpUrl } = await listen({ ...project, validator });
  const client = await connect({ mcpUrl });
  const expectedRevision = createHash("sha256").update(store).digest("hex");
  const apply = args => client.callTool({ name: "apply_ontology_change", arguments: { expectedRevision, change: add, reason, ...args } });
  for (const invalid of [
    { reason: "   " }, { path: "other.ttl" }, { change: { ...add, iri: "Audiobook" } },
    { change: { ...add, iri: "urn:x> a <urn:Bad" } }, { change: { ...add, kind: "deleteClass" } },
    { change: { ...add, parentIri: ns + "Missing" } },
  ]) expect((await apply(invalid)).isError).toBe(true);
  expect(calls).toBe(0);
  expect((await apply({})).structuredContent.error).toMatchObject({ code: "CHANGE_REJECTED", report });
  expect((await apply({})).structuredContent.error.code).toBe("VALIDATOR_TIMEOUT");
  expect(readFileSync(project.file)).toEqual(store);
  expect((await (await fetch(url + "/api/model")).json()).latestValidation).toBeNull();
  expect((await apply({})).structuredContent.error.code).toBe("REVISION_CONFLICT");
  expect(readFileSync(project.file, "utf8")).toBe(store + "\n# external edit");
  expect(readdirSync(project.modelDir)).toEqual(["ontology.ttl"]);
});

test("an invalid source or design cannot be extended through MCP", async () => {
  const project = fixture();
  let called = false;
  const validator = { async check() { called = true; return { ok: true, value: passed }; } };
  const { mcpUrl } = await listen({ ...project, validator });
  const client = await connect({ mcpUrl });
  for (const [extra, change, code] of [
    [":Incomplete a", add, "INVALID_TURTLE"],
    [":Store owl:imports <https://example.invalid/model> .", add, "IMPORTS_DISABLED"],
    [':Ebook <urn:lattice:aggregate> "wrong format" .', add, "INVALID_DESIGN"],
    [":Audiobook a owl:ObjectProperty .", add, "IRI_IN_USE"],
    ["", { kind: "defineAggregate", context: "Catalog", name: "Publication", rootIri: add.iri, invariants: ["A rule"] }, "UNKNOWN_CLASS"],
    ["", { kind: "defineAggregate", context: "Catalog", name: "Publication", rootIri: add.parentIri, invariants: ["A rule", "A rule"] }, "INVALID_DESIGN"],
  ]) {
    const source = store + extra;
    writeFileSync(project.file, source);
    const expectedRevision = createHash("sha256").update(source).digest("hex");
    const result = await client.callTool({ name: "apply_ontology_change", arguments: { expectedRevision, change, reason } });
    expect(result.structuredContent.error.code).toBe(code);
    expect(readFileSync(project.file, "utf8")).toBe(source);
  }
  expect(called).toBe(false);
});

test("MCP previews and saves the design example as one revision shared with the read-only canvas", async () => {
  const project = fixture();
  const original = readFileSync(new URL("../../../examples/online-store-design/.lattice/ontology.ttl", import.meta.url), "utf8")
    .replaceAll("\n", "\r\n");
  writeFileSync(project.file, original);
  const validator = { async check() { return { ok: true, value: passed }; } };
  const { url, mcpUrl } = await listen({ ...project, validator });
  const client = await connect({ mcpUrl });
  const read = async () => (await client.callTool({ name: "read_ontology", arguments: {} })).structuredContent;
  const before = await read();
  expect(before.coverageWarnings).toEqual([]);
  expect(before.projection.contexts).toHaveLength(3);
  const order = before.projection.aggregates.find(a => a.name === "Order");
  const { reason: previous, ...fields } = order;
  const change = { kind: "batch", changes: [
    { kind: "defineContext", name: "Shipping", purpose: "Deliver orders." },
    { kind: "updateContext", name: "Ordering", purpose: "Confirm an order." },
    { ...fields, kind: "updateAggregate", invariants: ["Every line must have a price."] },
  ] };
  const proposal = { change, reason, expectedRevision: before.revision };
  const preview = await client.callTool({ name: "preview_ontology_change", arguments: proposal });
  expect(preview.structuredContent).toMatchObject({ canApply: true, report: passed });
  expect(readFileSync(project.file, "utf8")).toEqual(original);
  const expectedCandidateRevision = preview.structuredContent.candidateRevision;
  const save = () => client.callTool({ name: "apply_ontology_change", arguments: { ...proposal, expectedCandidateRevision } });
  expect((await save()).structuredContent.revision).toBe(expectedCandidateRevision);
  expect((await save()).structuredContent.error.code).toBe("REVISION_CONFLICT");
  const after = await read();
  const model = await (await fetch(url + "/api/model")).json();
  expect(model.revision).toBe(expectedCandidateRevision);
  expect(model.projection).toEqual(after.projection);
  expect(model.projection.contexts).toHaveLength(4);
  expect(model.projection.contexts).toContainEqual({ name: "Shipping", purpose: "Deliver orders.", reason });
  expect(model.projection.contexts).toContainEqual({ name: "Ordering", purpose: "Confirm an order.", reason });
  expect(model.projection.aggregates).toContainEqual({ ...fields, invariants: change.changes[2].invariants, reason });
  expect(readFileSync(project.file, "utf8")).toContain(original.slice(original.indexOf(":CartAggregate a"), original.indexOf(":OrderAggregate a")));
  expect(after.projection.reactions).toHaveLength(3);
  const subscription = { kind: "defineReaction", iri: ns + "Notify", name: "Close on settlement",
    eventIri: ns + "PaymentReceived", commandIri: ns + "ArchiveCart" };
  const args = { expectedRevision: after.revision, reason, change: subscription };
  const proposed = await client.callTool({ name: "preview_ontology_change", arguments: args });
  expect(proposed.structuredContent.canApply).toBe(true);
  expect((await read()).revision).toBe(after.revision);
  const applied = await client.callTool({ name: "apply_ontology_change", arguments: {
    ...args, expectedCandidateRevision: proposed.structuredContent.candidateRevision,
  } });
  const canvas = await (await fetch(url + "/api/model")).json();
  expect(applied.structuredContent.revision).toBe(canvas.revision);
  expect(canvas.projection.reactions).toHaveLength(4);
  expect(canvas.projection).toEqual((await read()).projection);
});

test("trace_scenario follows the displayed revision across contexts without running a validator or writing files", async () => {
  const project = fixture();
  const original = readFileSync(new URL("../../../examples/online-store-design/.lattice/ontology.ttl", import.meta.url));
  writeFileSync(project.file, original);
  let checks = 0;
  const { url, mcpUrl } = await listen({ ...project, validator: { async check() { checks++; throw Error("unexpected check"); } } });
  const client = await connect({ mcpUrl });
  const model = await (await fetch(url + "/api/model")).json();
  const commandIri = ns + "PlaceOrder";
  const trace = args => client.callTool({ name: "trace_scenario", arguments: args });
  const reply = await trace({ commandIri, expectedRevision: model.revision });
  expect(reply.isError).toBe(false);
  expect(reply.structuredContent).toMatchObject({ commandIri, project: model.project, revision: model.revision });
  const { steps } = reply.structuredContent;
  expect(steps.map(step => step.name)).toEqual([
    "PlaceOrder", "OrderPlaced", "ArchiveCart", "InitiatePayment", "PaymentReceived", "MarkOrderPaid", "OrderPaid",
  ]);
  expect(steps[2]).toMatchObject({ parentIndex: 1, outcome: "no-events", reaction: { name: "Close checkout" } });
  expect(steps[3]).toMatchObject({ parentIndex: 1, context: "Payments", rootIri: ns + "Payment", reaction: { name: "Request payment" } });
  expect(steps.at(-1)).toMatchObject({ context: "Ordering", outcome: "no-subscribers" });
  expect((await trace({ commandIri: ns + "OrderPlaced" })).structuredContent.error.code).toBe("UNKNOWN_COMMAND");
  expect((await trace({ commandIri, extra: true })).isError).toBe(true);
  expect(readFileSync(project.file)).toEqual(original);
  writeFileSync(project.file, Buffer.concat([original, Buffer.from("\n# external edit")]));
  expect((await trace({ commandIri, expectedRevision: model.revision })).structuredContent.error.code).toBe("REVISION_CONFLICT");
  expect((await trace({ commandIri })).structuredContent.revision).not.toBe(model.revision);
  expect(checks).toBe(0);
  expect(readdirSync(project.modelDir)).toEqual(["ontology.ttl"]);
});
