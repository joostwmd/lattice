import { expect, test } from "bun:test";
import { aggregateScope, designMap, roleIn } from "../../../src/apps/web/canvas/design/map.ts";
import { designLayout } from "../../../src/apps/web/canvas/design/layout.ts";

const project = { kind: "project" };
const ordering = { kind: "context", context: "Ordering" };
const product = { context: "Catalog", name: "Product", rootIri: "urn:Product" };
const money = { iri: "urn:Money", role: "valueObject" };
const line = { iri: "urn:OrderLine", role: "entity" };
const order = { context: "Ordering", name: "Order", rootIri: "urn:Order", members: [line, money],
  references: [{ targetContext: "Catalog", targetRootIri: product.rootIri }] };
const cart = { ...order, name: "Cart", rootIri: "urn:Cart", members: [money] };
const empty = { name: "Delivery", purpose: "Handle parcels.", reason: "Separate handover." };
const projection = { contexts: [empty], aggregates: [product, order, cart] };

test("design map includes empty and legacy contexts, deduplicating only project-level arrows", () => {
  const map = designMap({ projection });
  const diagram = scope => designLayout({ scope, map });
  const overview = diagram(project);
  expect(overview.nodes).toHaveLength(3);
  expect(overview.edges).toHaveLength(1);
  const local = diagram(ordering);
  expect(local.nodes.filter(n => n.data.kind === "reference").map(n => n.data.aggregate)).toEqual([product]);
  expect(local.edges).toHaveLength(2);
  const detail = diagram(aggregateScope(order));
  expect(detail.nodes.map(n => n.data.kind)).toEqual(["members", "reference"]);
  expect(detail.edges).toHaveLength(1);
  expect(diagram({ kind: "context", context: "Delivery" }).nodes).toEqual([]);
});

test("roles and references use exact identities even when a root has several roles", () => {
  const other = { ...product, context: "Pricing" };
  const map = designMap({ projection: { aggregates: [other, product, order] } });
  expect(map.targets(order)).toEqual([product]);
  expect(roleIn({ aggregate: order, iri: order.rootIri })).toBe("Root");
  expect(roleIn({ aggregate: order, iri: line.iri })).toBe("Entity");
  expect(roleIn({ aggregate: order, iri: money.iri })).toBe("Value object");
  expect(roleIn({ aggregate: cart, iri: money.iri })).toBe("Value object");
  expect(roleIn({ aggregate: order, iri: "https://example.com/#OrderLine" })).toBeUndefined();
  expect(roleIn({ aggregate: order, iri: product.rootIri })).toBeUndefined();
});

test("a refreshed model falls back to the closest remaining boundary", () => {
  const detail = aggregateScope(order);
  expect(designMap({ projection }).resolve(detail)).toEqual(detail);
  expect(designMap({ projection: { aggregates: [cart] } }).resolve(detail)).toEqual(ordering);
  expect(designMap({ projection: { aggregates: [product] } }).resolve(detail)).toEqual(project);
  expect(designMap({ projection: {} }).resolve(detail)).toEqual({ kind: "ontology" });
});

test("event views follow exact IRIs across contexts, including multiple subscribers and cycles", () => {
  const paid = { iri: "urn:paid", name: "Paid", context: "Catalog", rootIri: product.rootIri };
  const placed = { iri: "urn:placed", name: "Placed", context: "Ordering", rootIri: order.rootIri };
  const place = { ...placed, iri: "urn:place", emits: [placed.iri] };
  const collect = { ...paid, iri: "urn:collect", emits: [paid.iri] };
  const close = { ...placed, iri: "urn:close", rootIri: cart.rootIri, emits: [] };
  const reactions = [
    { iri: "urn:one", eventIri: placed.iri, commandIri: collect.iri },
    { iri: "urn:two", eventIri: placed.iri, commandIri: close.iri },
    { iri: "urn:cycle", eventIri: paid.iri, commandIri: place.iri },
  ];
  const map = designMap({ projection: { ...projection, commands: [place, collect, close], events: [paid, placed], reactions } });
  const scope = { kind: "event", eventIri: placed.iri };
  const trace = { kind: "trace", commandIri: place.iri };
  expect(map.resolve(trace)).toEqual(trace);
  expect(designMap({ projection }).resolve(trace)).toEqual(project);
  expect(map.resolve(scope)).toEqual(scope);
  expect(designMap({ projection }).resolve(scope)).toEqual(project);
  const { published, incoming, commands } = map.behavior.inScope(aggregateScope(order));
  expect(commands).toEqual([place]);
  expect(published[0].publishers).toEqual([place]);
  expect(published[0].subscribers.map(item => item.command)).toEqual([collect, close]);
  expect(incoming.map(item => item.event)).toEqual([paid]);
  expect(map.behavior.inScope(aggregateScope(cart)).published).toHaveLength(0);
  expect(map.behavior.inScope(aggregateScope(cart)).incoming[0].event).toBe(placed);
});
