import { expect, test } from "bun:test";
import { z } from "zod";
import { UseCase } from "../../../src/application/execution/use-case.ts";

test("concurrent invocations each receive their own parsed object and dependencies", async () => {
  const schema = z.strictObject({ name: z.string().trim() });

  class Echo extends UseCase {
    unexpectedError = "READ_ONTOLOGY_FAILED";

    /** @param {{ readonly name: string }} input */
    async handle({ name }) {
      return { ok: true, value: this.dependencies.prefix + name };
    }
  }

  const calls = [
    new Echo({ schema, input: { name: " Ebook " }, dependencies: { prefix: "class " } }),
    new Echo({ schema, input: { name: " Product " }, dependencies: { prefix: "parent " } }),
  ];
  expect(await Promise.all(calls.map(call => call.execute()))).toEqual([
    { ok: true, value: "class Ebook" },
    { ok: true, value: "parent Product" },
  ]);
});
