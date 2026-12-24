import { expect, test } from "bun:test";
import { graphElements } from "../../../src/apps/web/canvas/graph-layout.ts";

const customer = "https://example.com/store#Customer";
const order = "https://example.com/store#Order";
const places = { iri: "https://example.com/store#places", domainIri: customer, rangeIri: order };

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
