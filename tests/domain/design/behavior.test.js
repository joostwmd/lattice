import { expect, test } from "bun:test";
import { Ontology } from "../../../src/domain/ontology/ontology.ts";

const reason = "Checkout records the agreed price.";
const order = { rootIri: "urn:Order", context: "Ordering" };
const payment = { rootIri: "urn:Payment", context: "Payments" };
const state = {
  classes: [order.rootIri, payment.rootIri], subclassEdges: [], disjointPairs: [],
  aggregates: [order, payment].map(owner => ({ ...owner, name: owner.context, reason, invariants: [] })),
};
const event = { iri: "urn:OrderPlaced", name: "OrderPlaced", ...order, reason };
const place = { iri: "urn:PlaceOrder", name: "PlaceOrder", ...order, emits: [event.iri], reason };
const pay = { iri: "urn:Pay", name: "Pay", ...payment, emits: [], reason };
const reaction = { iri: "urn:Collect", name: "Collect payment", eventIri: event.iri, commandIri: pay.iri, reason };

test("a rejected handler reassignment retains the original publisher and subscriptions", () => {
  const model = Ontology.reconstitute({ ...state, events: [event], commands: [pay, place], reactions: [reaction] });
  const apply = change => model.applyBehavior({ change, reason });
  expect(() => apply({ kind: "updateCommand", ...place, ...payment }))
    .toThrow(expect.objectContaining({ code: "EVENT_OWNER_MISMATCH" }));
  expect(() => apply({ kind: "removeBehavior", iri: pay.iri }))
    .toThrow(expect.objectContaining({ code: "ENTITY_REFERENCED" }));
  expect(() => apply({ kind: "removeBehavior", iri: reaction.iri })).not.toThrow();
  expect(() => apply({ kind: "removeBehavior", iri: event.iri }))
    .toThrow(expect.objectContaining({ code: "ENTITY_REFERENCED" }));
});

test("the target handler determines a reaction's context and names are scoped by kind and context", () => {
  const restore = commands => Ontology.reconstitute({ ...state, events: [event], commands, reactions: [reaction] });
  expect(() => restore([place, { ...pay, name: place.name }])).not.toThrow();
  expect(() => restore([place, { ...pay, name: place.name, ...order }]))
    .toThrow(expect.objectContaining({ code: "DUPLICATE_BEHAVIOR" }));
  expect(() => restore([place, pay, { ...pay, iri: event.iri, name: "Another" }]))
    .toThrow(expect.objectContaining({ code: "DUPLICATE_BEHAVIOR" }));
});
