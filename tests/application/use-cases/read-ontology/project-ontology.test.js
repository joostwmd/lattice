import { expect, test } from "bun:test";
import { projectOntology } from "../../../../src/application/use-cases/read-ontology/project-ontology.ts";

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
