import { expect, test } from "bun:test";
import { Ontology } from "../../../src/domain/ontology/ontology.ts";

const state = { classes: ["urn:Product"], subclassEdges: [], disjointPairs: [] };
const price = { iri: "urn:price", domainIri: "urn:Product", datatypeIri: "http://www.w3.org/2001/XMLSchema#decimal" };
const reason = "The catalog lists each product's price.";

test("data properties share IRI identity with object properties and classes", () => {
  const ontology = Ontology.reconstitute({ ...state, dataProperties: [price] });
  for (const change of [
    { kind: "defineDataProperty", ...price },
    { kind: "addClass", iri: price.iri },
    { kind: "defineObjectProperty", iri: price.iri, domainIri: price.domainIri, rangeIri: price.domainIri },
    { kind: "defineDataProperty", ...price, iri: price.domainIri },
  ]) {
    expect(() => ontology.apply({ change, reason })).toThrow(expect.objectContaining({ code: "IRI_IN_USE" }));
  }
});

test("data properties require a known domain and a supported XSD datatype without reserving rejected IRIs", () => {
  const ontology = Ontology.reconstitute(state);
  const define = fields => ontology.apply({ change: { kind: "defineDataProperty", ...price, ...fields }, reason });
  expect(() => define({ domainIri: "urn:Missing" })).toThrow(expect.objectContaining({ code: "UNKNOWN_CLASS" }));
  expect(() => define({ datatypeIri: "urn:Product" })).toThrow(expect.objectContaining({ code: "UNSUPPORTED_DATATYPE" }));
  expect(() => define({})).not.toThrow();
  expect(() => define({})).toThrow(expect.objectContaining({ code: "IRI_IN_USE" }));
});
