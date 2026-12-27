import { expect, test } from "bun:test";
import { Ontology } from "../../../src/domain/ontology/ontology.ts";

const state = { classes: ["urn:Order", "urn:Cart"], subclassEdges: [], disjointPairs: [] };
const order = {
  context: "Ordering", name: "Order", rootIri: "urn:Order",
  invariants: ["An order must have at least one line."],
};
const reason = "The order and its lines change together.";

test("stored aggregate names and roots are unique only within their context", () => {
  const ontology = Ontology.reconstitute({ ...state, aggregates: [{ ...order, reason }] });
  const define = fields => ontology.apply({ change: { kind: "defineAggregate", ...order, ...fields }, reason });

  expect(() => define({ rootIri: "urn:Cart" })).toThrow(expect.objectContaining({ code: "DUPLICATE_AGGREGATE" }));
  expect(() => define({ name: "Cart" })).toThrow(expect.objectContaining({ code: "DUPLICATE_AGGREGATE" }));
  expect(() => define({ name: "Cart", rootIri: "urn:Cart" })).not.toThrow();
  expect(() => define({ context: "Fulfillment" })).not.toThrow();
});

test("stored and proposed aggregates follow the same rules without reserving rejected names or roots", () => {
  const ontology = Ontology.reconstitute(state);
  for (const [fields, code] of [
    [{ rootIri: "urn:Missing" }, "UNKNOWN_CLASS"],
    [{ context: " " }, "INVALID_DESIGN"],
    [{ name: " " }, "INVALID_DESIGN"],
    [{ invariants: [] }, "INVALID_DESIGN"],
    [{ invariants: [" "] }, "INVALID_DESIGN"],
    [{ invariants: ["Repeated", "Repeated"] }, "INVALID_DESIGN"],
  ]) {
    const definition = { ...order, ...fields };
    expect(() => Ontology.reconstitute({ ...state, aggregates: [{ ...definition, reason }] }))
      .toThrow(expect.objectContaining({ code }));
    expect(() => ontology.apply({ change: { kind: "defineAggregate", ...definition }, reason }))
      .toThrow(expect.objectContaining({ code }));
  }
  expect(() => ontology.apply({ change: { kind: "defineAggregate", ...order }, reason })).not.toThrow();
});

test("an aggregate can use a root added after reconstitution", () => {
  const ontology = Ontology.reconstitute({ ...state, classes: [] });
  ontology.apply({ change: { kind: "addClass", iri: order.rootIri }, reason });
  const change = { kind: "defineAggregate", ...order };
  expect(() => ontology.apply({ change, reason })).not.toThrow();
  expect(() => ontology.apply({ change, reason })).toThrow(expect.objectContaining({ code: "DUPLICATE_AGGREGATE" }));
});
