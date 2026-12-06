import { LatticeError } from "../../../src/domain/errors.ts";
import { afterEach, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FileOntologyRepository } from "../../../src/infrastructure/filesystem/file-ontology-repository.ts";
import { N3TurtleParser } from "../../../src/infrastructure/turtle/n3-turtle-parser.ts";
import { resolveCredential } from "../../../src/apps/mcp/credential.ts";
import { createApiRoutes } from "../../../src/apps/api/routes.ts";

const main = fileURLToPath(new URL("../../../src/apps/api/main.ts", import.meta.url));
const store = readFileSync(new URL("../../../examples/online-store/.lattice/ontology.ttl", import.meta.url));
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

async function listen({ modelDir, webDir, validator }) {
  const routes = createApiRoutes({
    dependencies: {
      repository: new FileOntologyRepository({ modelDir }),
      parser: new N3TurtleParser(),
    },
    validator,
    project: "online store",
    token: "test-token",
    webDir,
  });
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: routes.fetch });
  cleanup.push(() => server.stop(true));
  return `http://127.0.0.1:${server.port}`;
}

async function connect({ url, token }) {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }));
  cleanup.push(() => client.close());
  return client;
}

test("the public canvas and authenticated MCP client see the same fresh, read-only projection", async () => {
  const project = fixture();
  const url = await listen(project);
  expect(await (await fetch(url)).text()).toBe("<title>Lattice</title>");
  const client = await connect({ url, token: "test-token" });
  const { tools } = await client.listTools();
  expect(tools.map(tool => tool.name)).toEqual(["read_ontology", "validate_ontology"]);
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
  const url = await listen(project);
  const client = await connect({ url, token: "test-token" });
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

test("only local hostnames and same-origin browser reads are accepted, and MCP always requires its token", async () => {
  const url = await listen(fixture());
  for (const headers of [{ Host: "example.com" }, { Origin: "https://example.com" }, { Origin: "http://localhost:9000" }]) {
    expect((await fetch(`${url}/api/model`, { headers })).status).toBe(403);
  }
  const forwarded = { Host: "localhost:7654", Origin: "http://localhost:7654" };
  expect((await fetch(`${url}/api/model`, { headers: forwarded })).status).toBe(200);
  expect((await fetch(`${url}/api/model`, { method: "PUT" })).status).toBe(405);
  expect((await fetch(`${url}/mcp`, { method: "POST" })).status).toBe(401);
  expect((await fetch(`${url}/mcp`, { method: "POST", headers: { Authorization: "Bearer incorrect" } })).status).toBe(401);
});

test("mounts MCP only at /mcp and retains method, challenge and response headers", async () => {
  const url = await listen(fixture());
  const denied = await fetch(url + "/mcp", { method: "POST" });
  expect(denied.headers.get("www-authenticate")).toBe('Bearer realm="Lattice"');
  for (const [path, method, status, allow] of [
    ["/mcp", "GET", 405, "POST"], ["/mcp", "DELETE", 405, "POST"],
    ["/api/model", "HEAD", 405, "GET"], ["/mcp/", "GET", 404, null],
  ]) {
    const response = await fetch(url + path, { method, headers: { Authorization: "Bearer test-token" } });
    expect(response.status).toBe(status);
    expect(response.headers.get("allow")).toBe(allow);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
});

test("startup generates a private per-process MCP credential", async () => {
  const { root, modelDir } = fixture();
  const env = { ...process.env, LATTICE_MODEL_DIR: modelDir, LATTICE_PORT: "0", TMPDIR: root };
  for (const key of ["LATTICE_PROJECT_NAME", "LATTICE_LISTEN_HOST", "LATTICE_MCP_TOKEN", "LATTICE_MCP_TOKEN_FILE"]) delete env[key];
  const child = spawn(process.execPath, [main], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  const exited = once(child, "exit");
  cleanup.push(async () => { child.kill(); await exited; });
  const [out, err] = await Promise.race([
    Promise.all([once(child.stdout, "data"), once(child.stderr, "data")]),
    exited.then(([code]) => { throw new Error(`Lattice exited during startup (${code})`); }),
  ]);
  const [, port] = /listening on 127\.0\.0\.1:(\d+)/.exec(out[0]);
  const [, file] = /MCP bearer token file: (.+)/.exec(err[0]);
  const token = readFileSync(file, "utf8").trim();
  expect(token.length).toBeGreaterThan(32);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(out[0].toString() + err[0].toString()).not.toContain(token);
  const client = await connect({ url: `http://127.0.0.1:${port}`, token });
  expect((await client.callTool({ name: "read_ontology" })).structuredContent.project).toBe("store");
});

test("the configured credential file rotates privately and the configured bearer takes precedence", () => {
  const { root, modelDir, webDir, file } = fixture();
  const tokenFile = join(root, "mcp-token");
  const options = { modelDir, webDir, tokenFile };
  const first = resolveCredential(options);
  const second = resolveCredential(options);
  expect(second.token).not.toBe(first.token);
  expect(readFileSync(tokenFile, "utf8").trim()).toBe(second.token);
  expect(statSync(tokenFile).mode & 0o777).toBe(0o600);
  expect(resolveCredential({ ...options, token: "explicit" })).toEqual({ token: "explicit" });
  expect(readFileSync(tokenFile, "utf8").trim()).toBe(second.token);
  expect(() => resolveCredential({ ...options, tokenFile: file })).toThrow();
  expect(readFileSync(file)).toEqual(store);
});

test("MCP validation checks the requested revision and keeps logical findings in the report", async () => {
  const project = fixture();
  const report = { profile: "passed", consistency: "failed", classSatisfiability: "not-run",
    findings: [{ code: "INCONSISTENT_ONTOLOGY" }] };
  const documents = [];
  const validator = { async check({ document }) { documents.push(document); return { ok: true, value: report }; } };
  const url = await listen({ ...project, validator });
  const client = await connect({ url, token: "test-token" });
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
  const url = await listen({ ...project, validator });
  const client = await connect({ url, token: "test-token" });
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
