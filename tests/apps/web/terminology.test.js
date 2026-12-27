import { expect, test } from "bun:test";
import { createRequire } from "node:module";
import { graphElements } from "../../../src/apps/web/canvas/graph-layout.ts";
import { Inspector } from "../../../src/apps/web/canvas/inspector.tsx";
import { CanvasNavigation } from "../../../src/apps/web/canvas/design/navigation.tsx";
import { designMap } from "../../../src/apps/web/canvas/design/map.ts";

// React belongs to the web workspace.
const web = createRequire(new URL("../../../src/apps/web/package.json", import.meta.url));
const { createElement } = web("react");
const { renderToStaticMarkup } = web("react-dom/server");

const digital = "urn:store:DigitalProduct", physical = "urn:store:PhysicalProduct", book = "urn:store:Ebook";
const projection = {
  classes: [book, digital, physical],
  subclassEdges: [{ child: book, parent: digital }],
  disjointPairs: [[digital, physical]],
};
const inferences = {
  subclassEdges: [], disjointPairs: [[book, physical]], equivalentPairs: [], objectAssertions: [],
  individualTypes: [{ individual: "urn:store:book42", classIri: book }], truncated: false,
};

function inspector({ selection, data = projection, report, derived, scope = { kind: "ontology" } }) {
  const view = createElement(Inspector, {
    model: { revision: "a".repeat(64), coverageWarnings: [], projection: data, latestValidation: report && { state: "completed", report } },
    selection, choose() {}, inferences: derived,
  });
  const value = { scope, key: JSON.stringify(scope), map: designMap({ projection: data }) };
  return renderToStaticMarkup(createElement(CanvasNavigation.Provider, { value }, view));
}

test("the inspector links a member to its boundary without implying that OWL checked the business rules", () => {
  const aggregate = { context: "Catalog", name: "Publication", rootIri: digital, members: [{ iri: book, role: "entity" }],
    reason: "Release a complete edition.", invariants: ["An edition needs a title."] };
  const data = { ...projection, aggregates: [aggregate] };
  const details = inspector({ selection: book, data });
  expect(details).toContain("Entity");
  expect(details).toContain("Publication");
  expect(details).toContain("An edition needs a title.");
  expect(inspector({ selection: physical, data })).toContain("Unassigned");
  const overview = inspector({ selection: null, data, scope: { kind: "aggregate", context: "Catalog", rootIri: digital },
    report: { classSatisfiability: "passed" } });
  expect(overview).toContain("OWL validation passed");
  expect(overview).toContain("Outside the OWL check");
  expect(overview).toContain("Release a complete edition.");
});

test("links and accessible descriptions distinguish type membership, overlap and equivalence", () => {
  const { edges } = graphElements({
    projection: { ...projection, classes: [...projection.classes, "urn:store:Download"],
      equivalentPairs: [[digital, "urn:store:Download"]] }, inferences,
  });
  expect(edges.map(edge => edge.label)).toEqual(["Is a type of", "Cannot overlap", "Means the same as", "Cannot overlap"]);
  expect(edges[0].ariaLabel).toBe(book + " is a type of " + digital);
  expect(edges[1].ariaLabel).toBe(digital + " and " + physical + " cannot overlap");
  expect(edges[3].ariaLabel).toBe("Logically derived · " + book + " and " + physical + " cannot overlap");
});

test("the inspector explains the selected pair and preserves the OWL term on hover", () => {
  const details = inspector({ selection: digital });
  expect(details).toContain("Cannot overlap with");
  expect(details).toContain("Nothing can be both DigitalProduct and PhysicalProduct.");
  expect(details).toContain('title="Disjoint with · owl:disjointWith"');
  const derived = inspector({ selection: book, derived: inferences });
  expect(derived).toContain("Ebook and PhysicalProduct cannot overlap");
  expect(derived).toContain("book42 is an example of Ebook");
  expect(derived).toContain("Logically derived");
});

test("the rule list separates quantity rules, other constraints and reverse relationships", () => {
  const propertyIri = "urn:store:contains";
  const details = inspector({ selection: propertyIri, data: {
    ...projection, objectProperties: [{ iri: propertyIri, domainIri: digital, rangeIri: book }],
    rules: [
      { kind: "addRestriction", iri: digital, propertyIri, restriction: { kind: "min", count: 2 } },
      { kind: "addRestriction", iri: digital, propertyIri, restriction: { kind: "allValuesFrom", targetIri: book } },
      { kind: "addInverseOf", iri: propertyIri, inverseIri: "urn:store:belongsTo" },
    ],
  } });
  expect(details).toContain("Quantity rules");
  expect(details).toContain("contains at least 2");
  expect(details).toContain("Constraints");
  expect(details).toContain("Reverse relationship");
  expect(details).toContain("opposite directions");
});

test("an impossible type and conflicting rules have separate plain-language explanations", () => {
  const axioms = [`SubClassOf(<${book}> <${digital}>)`, `DisjointClasses(<${digital}> <${physical}>)`,
    `SubClassOf(<${book}> <${physical}>)`];
  const impossible = inspector({ selection: book, data: {
    ...projection, subclassEdges: [...projection.subclassEdges, { child: book, parent: physical }],
  }, report: {
    profile: "passed", consistency: "passed", classSatisfiability: "failed", unsatisfiableClasses: [book],
    findings: [{ code: "UNSATISFIABLE_CLASS", iri: book, axioms }],
  } });
  expect(impossible).toContain("1 impossible type");
  expect(impossible).toContain("Ebook is a type of DigitalProduct.");
  expect(impossible).toContain("DigitalProduct and PhysicalProduct cannot overlap.");
  const conflict = inspector({ selection: book, report: {
    profile: "passed", consistency: "failed", classSatisfiability: "not-run",
    findings: [{ code: "INCONSISTENT_ONTOLOGY", axioms: [...axioms, `ClassAssertion(<${book}> <urn:store:book42>)`] }],
  } });
  expect(conflict).toContain("Conflicting rules");
  expect(conflict).toContain("book42 is an example of Ebook.");
  expect(conflict).toContain("The check for impossible types was skipped.");
});
