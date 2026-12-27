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

test("ownership is local to a context, values can be reused, and a rejected update retains the owner", () => {
  const entity = { iri: "urn:Line", role: "entity" };
  const money = { iri: "urn:Money", role: "valueObject" };
  const model = Ontology.reconstitute({ ...state, classes: [...state.classes, entity.iri, money.iri] });
  const define = fields => model.apply({ change: { kind: "defineAggregate", ...order, invariants: [], ...fields }, reason });
  const cart = { name: "Cart", rootIri: "urn:Cart" };
  define({ members: [entity, money] });
  for (const member of [entity, { ...money, role: "entity" }, { ...entity, role: "valueObject" }, { ...entity, iri: order.rootIri }]) {
    expect(() => define({ ...cart, members: [member] })).toThrow(expect.objectContaining({ code: "OWNERSHIP_CONFLICT" }));
  }
  define({ ...cart, members: [money] });
  expect(() => define({ kind: "updateAggregate", members: [{ ...entity, iri: cart.rootIri }] }))
    .toThrow(expect.objectContaining({ code: "OWNERSHIP_CONFLICT" }));
  expect(() => define({ ...cart, kind: "updateAggregate", members: [entity] }))
    .toThrow(expect.objectContaining({ code: "OWNERSHIP_CONFLICT" }));
  expect(() => define({ ...cart, context: "Fulfillment", members: [entity] })).not.toThrow();
});

test("reconstitution resolves forward references by context and root, regardless of record order", () => {
  const target = { targetContext: "Checkout", targetRootIri: "urn:Cart" };
  const cart = { ...order, context: "Checkout", name: "Cart", rootIri: "urn:Cart" };
  const restore = references => Ontology.reconstitute({ ...state, aggregates: [{ ...order, references }, cart] });
  expect(() => restore([target])).not.toThrow();
  for (const references of [[target, target], [{ ...target, targetContext: "Other" }],
    [{ targetContext: order.context, targetRootIri: order.rootIri }]]) {
    expect(() => restore(references)).toThrow(expect.objectContaining({ code: "INVALID_AGGREGATE_REFERENCE" }));
  }
});
