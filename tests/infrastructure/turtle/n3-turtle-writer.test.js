import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { N3TurtleWriter } from "../../../src/infrastructure/turtle/n3-turtle-writer.ts";

const writer = new N3TurtleWriter();
const removed = { subject: "urn:E", predicate: "urn:p", object: { kind: "iri", value: "urn:P" } };
const prefix = "\uFEFF@prefix : <urn:> .\r\n";
const other = ':E :label """😀 :E :p :P .\r\n# literal""" ; :other [ :q :P ] . # untouched\r\n';

test("remove only matching named triples, including repeated mentions, with original comments and line endings", () => {
  for (const [source, expected] of [
    [":E :p :P .\r\n", ""],
    [":E :p :P . # note\r\n", "# note\r\n"],
    [":E :p :P ; :q :X .", ":E :q :X ."],
    [":E :p :P ;\r\n    :q :X .", ":E\r\n    :q :X ."],
    [":E :p :P, :X .", ":E :p :X ."],
    [":E :p :P,\n    :X .", ":E :p\n    :X ."],
    [":E :p :X, :P, :Y .", ":E :p :X, :Y ."],
    [":E :p :X, :P .", ":E :p :X ."],
    [":E :q :X ;\r\n    :p :P .", ":E :q :X ."],
    [":E :p :P, :P ; :q :X ; :p :P .", ":E :q :X ."],
    [":E :p :P, :P ; ; .\r\n", ""],
    [":E :p :P .\r\n<urn:E> <urn:p> <urn:P> .\r\n", ""],
    [":E :p :P .\r\n\r\n:E :p :P .\r\n", "\r\n"],
    [":E :p :P .\r\nPREFIX : <urn:other:>\r\n:E :p :P .", "PREFIX : <urn:other:>\r\n:E :p :P ."],
  ]) {
    const document = prefix + other + source;
    const edited = writer.edit({ document, added: [], removed: [removed] });
    expect(edited.ok).toBe(true);
    expect(edited.value.document).toBe(prefix + other + expected);
    expect(edited.value.revision).toBe(createHash("sha256").update(edited.value.document).digest("hex"));
  }
});

test("base resolution and comments inside the target survive the edit", () => {
  const document = "@base <https://store.example/> .\n<E> <p> <D>, # keep\n  <P> . # also keep\n";
  const result = writer.edit({ document, added: [], removed: [{
    subject: "https://store.example/E", predicate: "https://store.example/p",
    object: { kind: "iri", value: "https://store.example/P" },
  }] });
  expect(result.ok).toBe(true);
  expect(result.value.document).toContain("<E> <p> <D>");
  expect(result.value.document).toContain("# keep\n");
  expect(result.value.document).toContain("# also keep\n");
  expect(result.value.document).not.toContain("<P>");
});

test("missing and unsupported source forms never yield an edited document", () => {
  for (const source of [":E :q :P .", ":E :p :P", ":E :p [ :q :P ] ."]) {
    const result = writer.edit({ document: prefix + source, added: [], removed: [removed] });
    expect(result.ok).toBe(false);
    expect(result.error.code).toBe("UNSUPPORTED_EDIT");
  }
});
