import { expect, mock, test } from "bun:test";
import { ReadOntology } from "../../../../src/application/use-cases/read-ontology/read-ontology.ts";
import { LatticeError } from "../../../../src/domain/errors.ts";

const snapshot = { document: "# sample", revision: "a".repeat(64) };
const repository = { load: async () => ({ ok: true, value: snapshot }) };

test.each([
  ["missing", undefined], ["null", null], ["array", []],
  ["string", "store"], ["unexpected field", { projectRoot: "/other" }],
])("rejects an invalid constructor query before loading the model (%s)", async (_label, query) => {
  const load = mock();
  const dependencies = { repository: { load }, parser: { parse: mock() } };
  const result = await new ReadOntology({ query, dependencies }).execute();
  expect(result.ok).toBe(false);
  expect(result.error).toBeInstanceOf(LatticeError);
  expect(result.error.code).toBe("INVALID_USE_CASE_INPUT");
  expect(load).not.toHaveBeenCalled();
});

test("parses the loaded document and returns its revision", async () => {
  const parse = mock(() => ({ ok: true, value: [] }));
  const dependencies = { repository, parser: { parse } };
  expect(await new ReadOntology({ query: {}, dependencies }).execute()).toEqual({
    ok: true,
    value: {
      revision: snapshot.revision,
      validation: "not-run",
      projection: { classes: [], subclassEdges: [], disjointPairs: [] },
      coverageWarnings: [],
    },
  });
  expect(parse).toHaveBeenCalledWith({ document: snapshot.document });
});

test("preserves a repository failure and keeps its cause out of serialized errors", async () => {
  const error = new LatticeError({ code: "MODEL_MISSING", cause: new Error("private path") });
  const dependencies = {
    repository: { load: async () => ({ ok: false, error }) },
    parser: { parse: mock() },
  };
  const result = await new ReadOntology({ query: {}, dependencies }).execute();
  expect(result.error).toBe(error);
  expect(JSON.parse(JSON.stringify(result.error))).toEqual({
    code: "MODEL_MISSING", message: error.message,
  });
  expect(dependencies.parser.parse).not.toHaveBeenCalled();
});

test("preserves the parser's syntax failure", async () => {
  const error = new LatticeError({ code: "INVALID_TURTLE" });
  const dependencies = { repository, parser: { parse: () => ({ ok: false, error }) } };
  const result = await new ReadOntology({ query: {}, dependencies }).execute();
  expect(result.error).toBe(error);
});

test("preserves a thrown LatticeError", async () => {
  const cause = new LatticeError({ code: "MODEL_READ_FAILED" });
  const dependencies = { repository: { load: async () => { throw cause; } }, parser: {} };
  const read = new ReadOntology({ query: {}, dependencies });
  await expect(read.execute()).rejects.toBe(cause);
});

test("wraps an unexpected exception with its cause and operation code", async () => {
  const cause = new TypeError("private diagnostic");
  const dependencies = { repository: { load: async () => { throw cause; } }, parser: {} };
  const read = new ReadOntology({ query: {}, dependencies });
  await expect(read.execute()).rejects.toMatchObject({
    name: "LatticeError", code: "READ_ONTOLOGY_FAILED", cause,
  });
});
