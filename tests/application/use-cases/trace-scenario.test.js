import { expect, test } from "bun:test";
import { TraceScenario } from "../../../src/application/use-cases/trace-scenario/trace-scenario.ts";
import { LatticeError } from "../../../src/domain/errors.ts";

test("scenario inputs are checked before loading a snapshot", async () => {
  let loads = 0;
  const dependencies = { repository: { load() { loads++; throw Error("unexpected load"); } } };
  for (const query of [{}, { commandIri: "relative" }, { commandIri: "urn:Start", expectedRevision: "wrong" }]) {
    const result = await new TraceScenario({ query, dependencies }).execute();
    expect(result.error.code).toBe("INVALID_USE_CASE_INPUT");
  }
  expect(loads).toBe(0);
});

test("scenario tracing preserves repository errors and wraps unexpected failures", async () => {
  const query = { commandIri: "urn:Start" };
  const error = new LatticeError({ code: "MODEL_MISSING" });
  const run = load => new TraceScenario({ query, dependencies: { repository: { load } } }).execute();
  expect((await run(async () => ({ ok: false, error }))).error).toBe(error);
  await expect(run(async () => { throw Error("private"); })).rejects.toMatchObject({ code: "TRACE_SCENARIO_FAILED" });
});
