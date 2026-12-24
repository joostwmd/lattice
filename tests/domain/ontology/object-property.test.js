import { expect, test } from "bun:test";
import { Ontology } from "../../../src/domain/ontology/ontology.ts";

const state = { classes: ["urn:Customer", "urn:Order"], subclassEdges: [], disjointPairs: [] };
const places = { iri: "urn:places", domainIri: "urn:Customer", rangeIri: "urn:Order" };
const reason = "The customer initiates checkout.";

test("object properties keep their own identity, including parallel and self relationships", () => {
  const ontology = Ontology.reconstitute({ ...state, objectProperties: [places] });
  const define = fields => ontology.apply({ change: { kind: "defineObjectProperty", ...places, ...fields }, reason });
  expect(() => define({})).toThrow(expect.objectContaining({ code: "IRI_IN_USE" }));
  expect(() => define({ iri: "urn:Order" })).toThrow(expect.objectContaining({ code: "IRI_IN_USE" }));
  expect(() => define({ iri: "urn:cancels" })).not.toThrow();
  expect(() => define({ iri: "urn:refers", rangeIri: "urn:Customer" })).not.toThrow();
  expect(() => ontology.apply({ change: { kind: "addClass", iri: "urn:cancels" }, reason }))
    .toThrow(expect.objectContaining({ code: "IRI_IN_USE" }));
});

test("rejecting an unknown endpoint never reserves the property IRI", () => {
  const ontology = Ontology.reconstitute(state);
  const define = fields => ontology.apply({ change: { kind: "defineObjectProperty", ...places, ...fields }, reason });
  for (const field of ["domainIri", "rangeIri"]) {
    expect(() => define({ [field]: "urn:Missing" })).toThrow(expect.objectContaining({ code: "UNKNOWN_CLASS" }));
  }
  expect(() => define({})).not.toThrow();
});
