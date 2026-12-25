import { expect, test } from "bun:test";
import { Ontology } from "../../../src/domain/ontology/ontology.ts";

const state = {
  classes: ["urn:Order", "urn:Line"], subclassEdges: [], disjointPairs: [],
  objectProperties: [
    { iri: "urn:contains", domainIri: "urn:Order", rangeIri: "urn:Line" },
    { iri: "urn:partOf", domainIri: "urn:Line", rangeIri: "urn:Order" },
  ],
  dataProperties: [{ iri: "urn:quantity", domainIri: "urn:Line", datatypeIri: "http://www.w3.org/2001/XMLSchema#integer" }],
};
const orderLines = { kind: "addRestriction", iri: "urn:Order", propertyIri: "urn:contains", restriction: { kind: "min", count: 1 } };
const inverse = { kind: "addInverseOf", iri: "urn:contains", inverseIri: "urn:partOf" };
const reason = "A purchase has at least one line.";

test("rules keep class and property identities, including inverse direction, across reconstitution", () => {
  const ontology = Ontology.reconstitute({ ...state, rules: [inverse, orderLines] });
  for (const change of [
    { ...orderLines, equivalent: false },
    { ...inverse, iri: inverse.inverseIri, inverseIri: inverse.iri },
  ]) {
    expect(() => ontology.apply({ change, reason })).toThrow(expect.objectContaining({ code: "RULE_ALREADY_ASSERTED" }));
  }
  expect(() => ontology.apply({ change: { ...orderLines, equivalent: true }, reason })).not.toThrow();
});

test("unsupported counts, missing classes and wrong property kinds cannot reserve a valid rule", () => {
  const ontology = Ontology.reconstitute(state);
  for (const [change, code] of [
    [{ ...orderLines, restriction: { kind: "min", count: -1 } }, "INVALID_RESTRICTION"],
    [{ ...orderLines, iri: "urn:missing" }, "UNKNOWN_CLASS"],
    [{ ...orderLines, propertyIri: "urn:missing" }, "UNKNOWN_PROPERTY"],
    [{ ...inverse, inverseIri: "urn:quantity" }, "INVALID_INVERSE"],
    [{ ...orderLines, restriction: { kind: "someValuesFrom", targetIri: "urn:missing" } }, "UNKNOWN_CLASS"],
    [{ ...orderLines, propertyIri: "urn:quantity", restriction: { kind: "hasValue", value: { kind: "iri", value: "urn:q" } } }, "INVALID_RESTRICTION"],
  ]) expect(() => ontology.apply({ change, reason })).toThrow(expect.objectContaining({ code }));
  expect(() => ontology.apply({ change: orderLines, reason })).not.toThrow();
});
