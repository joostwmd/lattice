import { expect, test } from "bun:test";
import { projectOntology } from "../../../../src/application/ontology/project-ontology.ts";

const rdfType = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const owl = "http://www.w3.org/2002/07/owl#";
const rdfs = "http://www.w3.org/2000/01/rdf-schema#";
const store = "https://example.com/store";
const product = { kind: "iri", value: store + "#Product" };
const ebook = { kind: "iri", value: store + "#Ebook" };
const digital = { kind: "iri", value: store + "#DigitalProduct" };
const physical = { kind: "iri", value: store + "#PhysicalProduct" };

test("projects the store statements once per asserted relation, independently of order", () => {
  const statements = [
    { subject: { kind: "iri", value: store }, predicate: rdfType, object: { kind: "iri", value: owl + "Ontology" } },
    ...[product, digital, physical, ebook].map(subject => ({
      subject, predicate: rdfType, object: { kind: "iri", value: owl + "Class" },
    })),
    { subject: ebook, predicate: rdfs + "subClassOf", object: digital },
    { subject: digital, predicate: rdfs + "subClassOf", object: product },
    { subject: physical, predicate: rdfs + "subClassOf", object: product },
    { subject: digital, predicate: owl + "disjointWith", object: physical },
  ];
  const expected = {
    projection: {
      classes: [digital.value, ebook.value, physical.value, product.value],
      subclassEdges: [
        { child: digital.value, parent: product.value },
        { child: ebook.value, parent: digital.value },
        { child: physical.value, parent: product.value },
      ],
      disjointPairs: [[digital.value, physical.value]],
    },
    coverageWarnings: [],
  };
  expect(projectOntology({ statements })).toEqual(expected);
  expect(projectOntology({
    statements: [
      ...statements.toReversed(), ...statements,
      { subject: physical, predicate: owl + "disjointWith", object: digital },
    ],
  })).toEqual(expected);
});

test("reports omitted predicates and keeps anonymous expressions and labels out of the graph", () => {
  const statements = [
    { subject: ebook, predicate: rdfType, object: { kind: "iri", value: rdfs + "Class" } },
    { subject: ebook, predicate: rdfs + "subClassOf", object: { kind: "blank", value: "b0" } },
    {
      subject: ebook, predicate: rdfs + "label",
      object: { kind: "literal", value: "Book", datatype: "http://www.w3.org/2001/XMLSchema#string" },
    },
  ];
  const { projection, coverageWarnings } = projectOntology({ statements });
  expect(projection).toEqual({ classes: [ebook.value], subclassEdges: [], disjointPairs: [] });
  expect(coverageWarnings).toHaveLength(2);
  expect(coverageWarnings[0]).toContain(rdfs + "label");
  expect(coverageWarnings[1]).toContain(rdfs + "subClassOf");
});

const relation = { kind: "iri", value: store + "#references" };
const declaration = { subject: relation, predicate: rdfType, object: { kind: "iri", value: owl + "ObjectProperty" } };
const domain = { subject: relation, predicate: rdfs + "domain", object: ebook };
const range = { subject: relation, predicate: rdfs + "range", object: product };

test("named object properties resolve independently of statement order and repeated triples", () => {
  const second = { kind: "iri", value: store + "#includes" };
  const statements = [range, domain, declaration, range, domain, declaration,
    ...[domain, declaration, range].map(statement => ({ ...statement, subject: second }))];
  const expected = {
    classes: [ebook.value, product.value], subclassEdges: [], disjointPairs: [],
    objectProperties: [second, relation].map(({ value: iri }) => ({ iri, domainIri: ebook.value, rangeIri: product.value })),
  };
  expect(projectOntology({ statements })).toEqual({ projection: expected, coverageWarnings: [] });
  expect(projectOntology({ statements: statements.toReversed() }).projection).toEqual(expected);
});

test("missing, multiple or anonymous endpoints never produce a partial object property", () => {
  const blank = { kind: "blank", value: "b0" };
  for (const fields of [
    [domain], [range], [domain, range, { ...domain, object: digital }], [domain, range, { ...range, object: digital }],
    [domain, range, { ...domain, object: blank }], [domain, { ...range, object: blank }],
  ]) {
    const { projection, coverageWarnings } = projectOntology({ statements: [declaration, ...fields] });
    expect(projection.objectProperties ?? []).toEqual([]);
    expect(coverageWarnings.join(" ")).toContain(relation.value);
  }
});

test("untyped and datatype properties never turn a literal datatype into a class", () => {
  const datatype = { kind: "iri", value: "http://www.w3.org/2001/XMLSchema#string" };
  for (const declarations of [[], [{ ...declaration, object: { kind: "iri", value: owl + "DatatypeProperty" } }]]) {
    const { projection, coverageWarnings } = projectOntology({ statements: [domain, { ...range, object: datatype }, ...declarations] });
    expect(projection.objectProperties ?? []).toEqual([]);
    expect(projection.classes).not.toContain(datatype.value);
    expect(coverageWarnings.length).toBeGreaterThan(0);
  }
});
