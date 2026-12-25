import { afterEach, expect, test } from "bun:test";
import { HermitOntologyValidator } from "../../../src/infrastructure/hermit/hermit-ontology-validator.ts";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fakeJava({ script, timeoutMs = 2000 }) {
  const root = mkdtempSync(join(tmpdir(), "lattice-validator-"));
  roots.push(root);
  const java = join(root, "java");
  writeFileSync(java, "#!/bin/sh\n" + script + "\n", { mode: 0o700 });
  return new HermitOntologyValidator({ java, timeoutMs });
}

const valid = { protocolVersion: 1, outcome: "completed", report: {
  profile: "passed", consistency: "passed", classSatisfiability: "passed", unsatisfiableClasses: [], findings: [],
} };
test.each([
  ["bad JSON", "echo partial"],
  ["nonzero exit after printing a pass", `echo '${JSON.stringify(valid)}'; exit 3`],
  ["unexpected version", `echo '${JSON.stringify({ ...valid, protocolVersion: 2 })}'`],
  ["missing inferences after successful reasoning", `echo '${JSON.stringify(valid)}'`],
  ["malformed inferred edges", `echo '${JSON.stringify({ ...valid, report: { ...valid.report, inferences: {
    subclassEdges: [{ child: "urn:a", parent: "urn:a" }], equivalentPairs: [], disjointPairs: [],
    individualTypes: [], objectAssertions: [], truncated: false,
  } } })}'`],
  ["inferences after consistency failure", `echo '${JSON.stringify({ ...valid, report: {
    profile: "passed", consistency: "failed", classSatisfiability: "not-run",
    findings: [{ code: "INCONSISTENT_ONTOLOGY" }],
    inferences: { subclassEdges: [], equivalentPairs: [], disjointPairs: [], individualTypes: [], objectAssertions: [], truncated: false },
  } })}'`],
  ["contradictory stages", `echo '${JSON.stringify({ ...valid, report: { ...valid.report, profile: "failed" } })}'`],
  ["excess output", "head -c 300000 /dev/zero"],
])("%s cannot produce a validation report", async (_name, script) => {
  const result = await fakeJava({ script }).check({ document: "" });
  expect(result.error.toJSON().code).toBe("VALIDATOR_FAILED");
});

test("bounds concurrent checks and a stalled process, then releases the slot", async () => {
  const validator = fakeJava({ script: "exec sleep 10", timeoutMs: 100 });
  const first = validator.check({ document: "" });
  expect((await validator.check({ document: "" })).error.code).toBe("VALIDATOR_BUSY");
  expect((await first).error.code).toBe("VALIDATOR_TIMEOUT");
  expect((await validator.check({ document: "" })).error.code).toBe("VALIDATOR_TIMEOUT");
});

test("missing Java reports an execution failure", async () => {
  const validator = new HermitOntologyValidator({ java: "/missing/lattice/java" });
  expect((await validator.check({ document: "" })).error.code).toBe("VALIDATOR_UNAVAILABLE");
});
