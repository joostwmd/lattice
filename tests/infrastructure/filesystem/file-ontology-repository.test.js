import { afterEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileOntologyRepository } from "../../../src/infrastructure/filesystem/file-ontology-repository.ts";

const roots = [];
const original = "# before\r\n";
const expectedRevision = createHash("sha256").update(original).digest("hex");

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "lattice-writes-"));
  roots.push(root);
  const modelDir = join(root, ".lattice");
  mkdirSync(modelDir);
  const file = join(modelDir, "ontology.ttl");
  writeFileSync(file, original);
  return { root, modelDir, file };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test("revision polling hashes original bytes including BOM and line endings, without following symlinks", async () => {
  const { root, modelDir, file } = fixture();
  const repo = new FileOntologyRepository({ modelDir });
  expect(await repo.currentRevision()).toEqual({ ok: true, value: expectedRevision });
  const bytes = Buffer.from("\uFEFF# after\r\n");
  writeFileSync(file, bytes);
  expect(await repo.currentRevision()).toEqual({ ok: true, value: createHash("sha256").update(bytes).digest("hex") });
  expect(readFileSync(file)).toEqual(bytes);
  expect(readdirSync(modelDir)).toEqual(["ontology.ttl"]);
  rmSync(file);
  expect((await repo.currentRevision()).error.code).toBe("MODEL_MISSING");
  const outside = join(root, "other.ttl");
  writeFileSync(outside, original);
  symlinkSync(outside, file);
  expect((await repo.currentRevision()).error.code).toBe("MODEL_READ_FAILED");
});

test("two writers racing from the same revision save exactly once and keep the original permissions", async () => {
  const { modelDir, file } = fixture();
  chmodSync(file, 0o640);
  const documents = ["# first candidate", "# second candidate"];
  const results = await Promise.all(documents.map(document =>
    new FileOntologyRepository({ modelDir }).saveIfCurrent({ expectedRevision, document })));
  const winner = results.findIndex(result => result.ok);
  expect(results.filter(result => result.ok)).toHaveLength(1);
  expect(["MODEL_LOCKED", "REVISION_CONFLICT"]).toContain(results[1 - winner].error.code);
  expect(readFileSync(file, "utf8")).toBe(documents[winner]);
  expect(statSync(file).mode & 0o777).toBe(0o640);
  expect(results[winner].value).toBe(createHash("sha256").update(documents[winner]).digest("hex"));
  expect(readdirSync(modelDir)).toEqual(["ontology.ttl"]);
});

test("an existing writer lock survives a rejected save", async () => {
  const { modelDir, file } = fixture();
  mkdirSync(join(modelDir, ".ontology.ttl.lock"));
  const repository = new FileOntologyRepository({ modelDir });
  const result = await repository.saveIfCurrent({ expectedRevision, document: "# another candidate" });
  expect(result.error.code).toBe("MODEL_LOCKED");
  expect(readFileSync(file, "utf8")).toBe(original);
  expect(readdirSync(modelDir).sort()).toEqual([".ontology.ttl.lock", "ontology.ttl"]);
});

test("a symlink in place of the model file or directory cannot redirect a write", async () => {
  const { root, modelDir, file } = fixture();
  const outside = join(root, "other.ttl");
  writeFileSync(outside, original);
  const link = join(root, "model-link");
  symlinkSync(modelDir, link);
  const save = modelDir => new FileOntologyRepository({ modelDir }).saveIfCurrent({ expectedRevision, document: "# replacement" });
  expect((await save(link)).error.code).toBe("MODEL_READ_FAILED");
  expect(readFileSync(file, "utf8")).toBe(original);
  rmSync(file);
  symlinkSync(outside, file);
  expect((await save(modelDir)).error.code).toBe("MODEL_READ_FAILED");
  expect(readFileSync(outside, "utf8")).toBe(original);
  expect(readdirSync(modelDir)).toEqual(["ontology.ttl"]);
});
