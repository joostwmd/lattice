import { N3TurtleParser } from "../../../../src/infrastructure/turtle/n3-turtle-parser.ts";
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

const dataDeclaration = { ...declaration, object: { kind: "iri", value: owl + "DatatypeProperty" } };
const xsd = "http://www.w3.org/2001/XMLSchema#";
const dataRange = { ...range, object: { kind: "iri", value: xsd + "string" } };

test("declared data properties use literal ranges without introducing datatype classes", () => {
  for (const type of ["string", "integer", "decimal", "boolean", "dateTime"]) {
    const datatypeIri = xsd + type;
    const field = { ...range, object: { kind: "iri", value: datatypeIri } };
    const statements = [field, domain, dataDeclaration, dataDeclaration, domain, field];
    expect(projectOntology({ statements })).toEqual({
      projection: { classes: [ebook.value], subclassEdges: [], disjointPairs: [],
        dataProperties: [{ iri: relation.value, domainIri: ebook.value, datatypeIri }] },
      coverageWarnings: [],
    });
  }
});

test("ambiguous or unsupported properties are omitted with a coverage warning", () => {
  for (const statements of [
    [domain, dataRange], [domain, dataRange, declaration], [dataDeclaration, domain], [dataDeclaration, dataRange],
    [dataDeclaration, domain, range], [dataDeclaration, domain, dataRange, declaration],
    [dataDeclaration, domain, dataRange, { ...domain, object: digital }],
    [dataDeclaration, domain, dataRange, { ...dataRange, object: { kind: "iri", value: xsd + "integer" } }],
    [dataDeclaration, domain, { ...dataRange, object: { kind: "blank", value: "b0" } }],
    [dataDeclaration, domain, { ...dataRange, object: { kind: "iri", value: xsd + "unsupported" } }],
  ]) {
    const { projection, coverageWarnings } = projectOntology({ statements });
    expect(projection.dataProperties ?? []).toEqual([]);
    expect(projection.objectProperties ?? []).toEqual([]);
    expect(projection.classes).toEqual([]);
    expect(coverageWarnings.length).toBeGreaterThan(0);
  }
});

test("hand-written Turtle recognizes supported rules, deduplicates inverses and reports malformed expressions", () => {
  const document = `
    @prefix : <https://example.com/store#> .
    @prefix owl: <http://www.w3.org/2002/07/owl#> .
    @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
    @prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
    @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
    :Product a owl:Class .
    :DigitalProduct a owl:Class ; owl:equivalentClass :Download .
    :Ebook a owl:Class ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty :references ;
      owl:minQualifiedCardinality "1"^^xsd:nonNegativeInteger ; owl:onClass :DigitalProduct ] .
    :references a owl:ObjectProperty ; rdfs:domain :Ebook ; rdfs:range :Product ; owl:inverseOf :back .
    :back a owl:ObjectProperty ; rdfs:domain :Product ; rdfs:range :Ebook ; owl:inverseOf :references .
    :Ebook rdfs:subClassOf [ a owl:Restriction ; owl:onProperty :back ;
      owl:someValuesFrom :Product ; owl:allValuesFrom :Product ] .
    :Ebook owl:equivalentClass [ owl:intersectionOf _:loop ] .
    _:loop rdf:first :Product ; rdf:rest _:loop .
  `;
  const parsed = new N3TurtleParser().parse({ document });
  expect(parsed.ok).toBe(true);
  const { projection, coverageWarnings } = projectOntology({ statements: parsed.value });
  expect(projection.rules).toHaveLength(2);
  expect(projection.rules).toContainEqual({ kind: "addRestriction", iri: ebook.value, propertyIri: relation.value,
    restriction: { kind: "min", count: 1, targetIri: digital.value } });
  expect(projection.equivalentPairs).toEqual([[digital.value, store + "#Download"]]);
  expect(coverageWarnings.join(" ")).toContain("intersectionOf");
  expect(coverageWarnings.join(" ")).toContain("someValuesFrom");
  expect(coverageWarnings.join(" ")).not.toContain("minQualifiedCardinality");
});
