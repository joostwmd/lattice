import { expect, test } from "bun:test";
import { graphElements } from "../../../src/apps/web/canvas/graph-layout.ts";

const customer = "https://example.com/store#Customer";
const order = "https://example.com/store#Order";
const places = { iri: "https://example.com/store#places", domainIri: customer, rangeIri: order };

test("inference paths connect visible named classes without adding inferred edges to the assertion list", () => {
  const a = "urn:A", b = "urn:B", c = "urn:C", d = "urn:D";
  const projection = {
    classes: [a,b,c,d], subclassEdges: [{ child: b, parent: a }, { child: c, parent: b }], disjointPairs: [],
  };
  const inferences = {
    subclassEdges: [{ child: c, parent: a }, { child: c, parent: "urn:Missing" }],
    disjointPairs: [[c,d]], equivalentPairs: [[b,d]], individualTypes: [], objectAssertions: [], truncated: false,
  };
  const { nodes, edges } = graphElements({ projection, inferences });
  const inferred = edges.filter(e => e.type === "inferred");
  expect(nodes).toHaveLength(4);
  expect(inferred).toHaveLength(3);
  expect(edges).toHaveLength(5);
  expect(new Set(edges.map(edge => edge.id)).size).toBe(5);
  expect(inferred[0].source).toBe(encodeURIComponent(c));
  expect(inferred[0].target).toBe(encodeURIComponent(a));
  for (const edge of inferred) {
    expect(edge.data.path).not.toMatch(/NaN|undefined/);
    expect(edge.style.strokeDasharray).toBeDefined();
  }
  expect(graphElements({ projection }).edges).toHaveLength(2);
});

test("data properties expand the domain card without datatype nodes or extra edges", () => {
  const dataProperties = ["price", "tax"].map(name => ({
    iri: "urn:" + name, domainIri: order, datatypeIri: "http://www.w3.org/2001/XMLSchema#decimal",
  }));
  const projection = {
    classes: [customer, order], subclassEdges: [], disjointPairs: [], objectProperties: [places], dataProperties,
  };
  const { nodes, edges } = graphElements({ projection });
  const concepts = nodes.filter(node => node.type === "concept");
  expect(concepts).toHaveLength(2);
  expect(edges).toHaveLength(1);
  const [subject, object] = concepts;
  expect(subject.data.attributes).toEqual([]);
  expect(object.data.attributes).toEqual(dataProperties);
  expect(object.height).toBeGreaterThan(subject.height);
  expect(subject.position.y + subject.height).toBeLessThan(object.position.y);
  expect(object.measured.height).toBe(object.height);
});

test("parallel, opposite and self properties have independent labels and directed paths", () => {
  const projection = {
    classes: [customer, order], subclassEdges: [], disjointPairs: [],
    objectProperties: [
      places, { ...places, iri: "https://example.org/another#places" },
      { iri: "urn:placedBy", domainIri: order, rangeIri: customer },
      { iri: "urn:refers", domainIri: customer, rangeIri: customer },
    ],
  };
  const { nodes, edges } = graphElements({ projection });
  const labels = nodes.filter(node => node.type === "propertyLabel");
  expect(nodes.filter(node => node.type === "concept")).toHaveLength(2);
  expect(labels.map(node => node.data.iri)).toEqual(projection.objectProperties.map(p => p.iri));
  expect(new Set(labels.map(node => JSON.stringify(node.position))).size).toBe(4);
  expect(new Set(edges.map(edge => edge.id)).size).toBe(4);
  expect(new Set(edges.map(edge => edge.data.path)).size).toBe(4);
  for (const { iri, domainIri, rangeIri } of projection.objectProperties) {
    const edge = edges.find(edge => edge.data.iri === iri);
    expect(edge.source).toBe(encodeURIComponent(domainIri));
    expect(edge.target).toBe(encodeURIComponent(rangeIri));
    expect(edge.markerEnd).toBeDefined();
    expect(edge.data.path).not.toMatch(/NaN|undefined/);
  }
});

test("a property pointing to a superclass leaves the hierarchy upright and points at the range", () => {
  const projection = {
    classes: [customer, order, "urn:SpecialOrder"],
    subclassEdges: [{ child: "urn:SpecialOrder", parent: order }], disjointPairs: [],
    objectProperties: [places],
  };
  const { nodes, edges } = graphElements({ projection });
  const [subject, object, child] = nodes;
  expect(object.position.y).toBeLessThan(child.position.y);
  const property = edges.find(edge => edge.type === "property");
  expect(property.source).toBe(subject.id);
  expect(property.target).toBe(object.id);
  const coordinates = property.data.path.split(" L ");
  const startY = Number(coordinates[0].split(" ").at(-1));
  const endY = Number(coordinates.at(-1).split(" ").at(-1));
  expect(startY).toBeGreaterThan(endY);
});

test("the store layout handles inferred links alongside isolated member types and object properties", () => {
  const [cart, item, digital, ebook, money, order, line, payment, physical, product] =
    ["Cart","CartItem","DigitalProduct","Ebook","Money","Order","OrderLine","Payment","PhysicalProduct","Product"].map(name => "urn:" + name);
  const projection = {
    classes: [cart, item, digital, ebook, money, order, line, payment, physical, product],
    subclassEdges: [{ child: digital, parent: product }, { child: ebook, parent: digital }, { child: physical, parent: product }],
    disjointPairs: [[digital, physical]],
    objectProperties: [
      { iri: "urn:forProduct", domainIri: line, rangeIri: product },
      { iri: "urn:hasLine", domainIri: order, rangeIri: line },
      { iri: "urn:paysFor", domainIri: payment, rangeIri: order },
    ],
  };
  const inferences = { subclassEdges: [{ child: ebook, parent: product }], disjointPairs: [[ebook, physical]], equivalentPairs: [] };
  const { nodes, edges } = graphElements({ projection, inferences });
  expect(nodes).toHaveLength(13);
  expect(edges.filter(e => e.type === "inferred")).toHaveLength(2);
  expect(nodes.every(n => Number.isFinite(n.position.x) && Number.isFinite(n.position.y))).toBe(true);
});
