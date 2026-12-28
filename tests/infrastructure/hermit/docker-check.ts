// Run explicitly with: bun tests/infrastructure/hermit/docker-check.ts <local-image>
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const image = process.argv[2] ?? "lattice:dev";
const seed = readFileSync(new URL("../../fixtures/online-store.ttl", import.meta.url), "utf8");
const overlap = seed + ":Ebook rdfs:subClassOf :PhysicalProduct .\n";
const asserted = overlap + ":book42 a owl:NamedIndividual, :Ebook .\n";
const order = seed + `
:hasCustomer a owl:ObjectProperty .
:Customer a owl:Class .
:Order a owl:Class ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty :hasCustomer ; owl:someValuesFrom :Customer ] .
:order1 a owl:NamedIndividual, :Order .
`;
const purchases = seed + `
:Customer a owl:Class .
:Order a owl:Class .
:Parcel a owl:Class ; owl:disjointWith :Customer, :Order .
:places a owl:ObjectProperty ; rdfs:domain :Customer ; rdfs:range :Order .
:alice a owl:NamedIndividual .
:order1 a owl:NamedIndividual .
`;
const catalog = seed + `
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
:price a owl:DatatypeProperty ; rdfs:domain :Product ; rdfs:range xsd:decimal .
:name a owl:DatatypeProperty ; rdfs:domain :Product ; rdfs:range xsd:string .
:stock a owl:DatatypeProperty ; rdfs:domain :Product ; rdfs:range xsd:integer .
:available a owl:DatatypeProperty ; rdfs:domain :Product ; rdfs:range xsd:boolean .
:createdAt a owl:DatatypeProperty ; rdfs:domain :Product ; rdfs:range xsd:dateTime .
:book42 a owl:NamedIndividual, :Product ; :name "Book" ; :stock 5 ; :available true ;
    :createdAt "2026-12-25T10:00:00Z"^^xsd:dateTime .
`;
const cardinality = '[ a owl:Restriction ; owl:onProperty :hasCustomer ; owl:maxCardinality "0"^^<http://www.w3.org/2001/XMLSchema#nonNegativeInteger> ]';
const ns = "https://example.com/store#";
const rules = purchases + `
:placedBy a owl:ObjectProperty ; owl:inverseOf :places ; rdfs:domain :Order ; rdfs:range :Customer .
:alice :places :order1 .
:Buyer a owl:Class ; owl:equivalentClass [ a owl:Restriction ; owl:onProperty :places ; owl:someValuesFrom :Order ] .
:Shopper a owl:Class ; owl:equivalentClass [ a owl:Restriction ; owl:onProperty :places ; owl:someValuesFrom :Order ] .
:Order rdfs:subClassOf [ a owl:Restriction ; owl:onProperty :placedBy ;
  owl:qualifiedCardinality "1"^^<http://www.w3.org/2001/XMLSchema#nonNegativeInteger> ; owl:onClass :Customer ] .
:User a owl:Class ; owl:equivalentClass [ a owl:Class ; owl:unionOf ( :Buyer :Customer ) ] .
:Consumer a owl:Class ; owl:equivalentClass [ a owl:Class ; owl:intersectionOf ( :Buyer :Customer ) ] .
`;
const root = mkdtempSync(join(tmpdir(), "lattice-validation-"));
const file = join(root, "ontology.ttl");

function validate({ document, args = [], exit = 0 }: { readonly document: string; readonly args?: string[]; readonly exit?: number }) {
  writeFileSync(file, document);
  const invocation = spawnSync("docker", [
    "run", "--rm", "--network", "none", "--mount", `type=bind,source=${root},target=/model,readonly`, image, "validate", ...args,
  ], { encoding: "utf8", timeout: 30000 });
  assert.equal(invocation.status, exit, invocation.stdout + invocation.stderr);
  assert.equal(readFileSync(file, "utf8"), document);
  assert.deepEqual(readdirSync(root), ["ontology.ttl"]);
  if (!invocation.stdout.trim()) return JSON.parse(invocation.stderr);
  const report = JSON.parse(invocation.stdout);
  assert.equal(report.revision, createHash("sha256").update(document).digest("hex"));
  return report;
}

try {
  const clean = validate({ document: "\uFEFF" + seed.replaceAll("\n", "\r\n") });
  assert.equal(clean.classSatisfiability, "passed");
  const design = readFileSync(new URL("../../../examples/online-store-design/.lattice/ontology.ttl", import.meta.url), "utf8");
  const checkout = validate({ document: design });
  assert.equal(checkout.classSatisfiability, "passed");
  assert.deepEqual(checkout.inferences, clean.inferences);
  for (const conflict of [":PlaceOrder a lattice:DomainEvent .", ":RequestPayment lattice:triggers :OrderPlaced ."]) {
    const result = validate({ document: design + conflict, exit: 1 });
    assert.equal(result.profile, "passed");
    assert.equal(result.consistency, "failed");
    assert.equal(result.classSatisfiability, "not-run");
  }
  assert.deepEqual(clean.unsatisfiableClasses, []);
  assert.deepEqual(clean.inferences, {
    subclassEdges: [{ child: ns + "Ebook", parent: ns + "Product" }],
    equivalentPairs: [], disjointPairs: [[ns + "Ebook", ns + "PhysicalProduct"]],
    individualTypes: [], objectAssertions: [], truncated: false,
  });
  const inferred = validate({ document: rules }).inferences;
  assert.ok(inferred.equivalentPairs.some(([a, b]: string[]) => a === ns + "Buyer" && b === ns + "Shopper"));
  assert.ok(inferred.individualTypes.some((item: { individual: string; classIri: string }) =>
    item.individual === ns + "alice" && item.classIri === ns + "Buyer"));
  assert.deepEqual(inferred.objectAssertions, [
    { subject: ns + "order1", propertyIri: ns + "placedBy", object: ns + "alice" },
  ]);
  const sameAndData = validate({ document: catalog + `
:displayName a owl:DatatypeProperty ; rdfs:domain :Product ; rdfs:range xsd:string .
:name rdfs:subPropertyOf :displayName .
:alias a owl:NamedIndividual ; owl:sameAs :book42 .
:other a owl:NamedIndividual ; owl:sameAs :alias .
` }).inferences;
  assert.deepEqual(sameAndData.sameIndividuals, [[ns + "book42", ns + "other"]]);
  assert.ok(sameAndData.dataAssertions?.some((item: {subject: string; propertyIri: string; value: string}) =>
    item.subject === ns + "book42" && item.propertyIri === ns + "displayName" && item.value === "Book"));
  const negative = purchases + `
[ a owl:NegativePropertyAssertion ; owl:sourceIndividual :alice ; owl:assertionProperty :places ]
    owl:targetIndividual :order1 .
`;
  assert.equal(validate({ document: negative }).consistency, "passed");
  assert.equal(validate({ document: negative + ":alice :places :order1 .", exit: 1 }).consistency, "failed");
  assert.equal(validate({ document: catalog + `
[ a owl:NegativePropertyAssertion ; owl:sourceIndividual :book42 ; owl:assertionProperty :stock ]
    owl:targetValue 5 .`, exit: 1 }).consistency, "failed");
  const advanced = validate({ document: catalog + `
:related a owl:ObjectProperty ; rdfs:domain :Product ; rdfs:range :Product .
:indirect a owl:ObjectProperty ; rdfs:domain :Product ; rdfs:range :Product ;
    owl:propertyChainAxiom ( :related :related ) .
:Product owl:hasKey ( :name ) .
:book42 :related :book43 .
:book43 a owl:NamedIndividual, :Product ; :related :book44 .
:book44 a owl:NamedIndividual, :Product .
:alias a owl:NamedIndividual, :Product ; :name "Book" .
:Special a owl:Class ; owl:equivalentClass [ a owl:Class ; owl:oneOf ( :book42 :book43 ) ] .
:SelfRelated a owl:Class ; owl:equivalentClass [ a owl:Restriction ; owl:onProperty :related ; owl:hasSelf true ] .
:book44 :related :book44 .
:Download a owl:Class ; owl:equivalentClass [ a owl:Class ; owl:intersectionOf (
    :Product [ a owl:Class ; owl:complementOf :PhysicalProduct ] ) ] .
:book42 a :Ebook .
` }).inferences;
  assert.ok(advanced.objectAssertions.some((a: {subject: string; propertyIri: string; object: string}) =>
    a.subject === ns + "book42" && a.propertyIri === ns + "indirect" && a.object === ns + "book44"));
  assert.deepEqual(advanced.sameIndividuals, [[ns + "alias", ns + "book42"]]);
  for (const [individual, type] of [["book42", "Special"], ["book42", "Download"], ["book44", "SelfRelated"]]) {
    assert.ok(advanced.individualTypes.some((a: {individual: string; classIri: string}) =>
      a.individual === ns + individual && a.classIri === ns + type));
  }
  const dataLimit = catalog + `
:Product rdfs:subClassOf [ a owl:Restriction ; owl:onProperty :price ;
  owl:maxCardinality "1"^^<http://www.w3.org/2001/XMLSchema#nonNegativeInteger> ] .
:book42 :price 19.99, 29.99 .
`;
  assert.equal(validate({ document: dataLimit, exit: 1 }).consistency, "failed");
  const chain = Array.from({ length: 40 }, (_, i) => `:T${i} a owl:Class ; rdfs:subClassOf :T${i + 1} .`).join("\n");
  const limited = validate({ document: seed + chain + "\n:T40 a owl:Class ." }).inferences;
  assert.equal(limited.truncated, true);
  assert.ok(limited.subclassEdges.length <= 512);
  const impossible = validate({ document: overlap, exit: 1 });
  assert.equal(impossible.consistency, "passed");
  assert.equal(impossible.findings[0].axioms.length, 3);
  assert.deepEqual(impossible.findings, validate({ document: overlap, exit: 1 }).findings);
  assert.deepEqual(impossible.unsatisfiableClasses, ["https://example.com/store#Ebook"]);
  assert.deepEqual(impossible.inferences.subclassEdges, []);
  const inconsistent = validate({ document: asserted, exit: 1 });
  assert.equal(inconsistent.consistency, "failed");
  assert.equal(inconsistent.findings[0].axioms.length, 4);
  assert.ok(inconsistent.findings[0].axioms.some((a: string) => a.includes(ns + "book42")));
  assert.equal(inconsistent.classSatisfiability, "not-run");
  assert.equal(inconsistent.unsatisfiableClasses, undefined);
  assert.equal(inconsistent.inferences, undefined);
  assert.equal(validate({ document: asserted.replace("owl:disjointWith :PhysicalProduct", "rdfs:subClassOf :Product") }).consistency, "passed");
  assert.equal(validate({ document: order }).consistency, "passed");
  assert.equal(validate({ document: purchases + ":alice :places :order1 ." }).consistency, "passed");
  assert.equal(validate({ document: catalog }).classSatisfiability, "passed");
  assert.equal(validate({ document: catalog + ":book42 :price 19.99 ." }).classSatisfiability, "passed");
  const wrongType = validate({ document: catalog + ':book42 :price "expensive" .', exit: 1 });
  assert.equal(wrongType.profile, "passed");
  assert.equal(wrongType.consistency, "failed");
  assert.equal(wrongType.classSatisfiability, "not-run");
  for (const individual of [":alice", ":order1"]) {
    const document = purchases + `:alice :places :order1 . ${individual} a :Parcel .`;
    assert.equal(validate({ document, exit: 1 }).consistency, "failed");
  }
  assert.equal(validate({ document: order + `:order1 a ${cardinality} .`, exit: 1 }).consistency, "failed");
  const invalid = validate({ document: order + `:hasCustomer a owl:TransitiveProperty . :Order rdfs:subClassOf ${cardinality} .`, exit: 1 });
  assert.equal(invalid.profile, "failed");
  assert.equal(invalid.inferences, undefined);
  assert.equal(invalid.consistency, "not-run");
  assert.equal(invalid.classSatisfiability, "not-run");
  assert.equal(validate({ document: seed + ":Broken a", exit: 1 }).code, "INVALID_TURTLE");
  assert.equal(validate({ document: seed + "@prefix x: <http://www.w3.org/2002/07/owl#> . :O x:imports <https://example.invalid/import> .", exit: 1 }).code, "IMPORTS_DISABLED");
  assert.equal(validate({ document: seed + ':Ebook rdfs:label "x"^^:UnknownDatatype .', exit: 1 }).code, "UNSUPPORTED_MODEL");
  assert.equal(validate({ document: seed + ":Ebook owl:notARealAxiom :Product .", exit: 1 }).code, "UNSUPPORTED_MODEL");
  assert.equal(validate({ document: seed + ":rule a <http://www.w3.org/2003/11/swrl#Imp> .", exit: 1 }).code, "UNSUPPORTED_MODEL");
  assert.equal(validate({ document: seed, args: ["--expected-revision", "0".repeat(64)], exit: 1 }).code, "REVISION_CONFLICT");
  assert.equal(validate({ document: "#".repeat(1024 * 1024 + 1), exit: 1 }).code, "MODEL_TOO_LARGE");
  console.log("Real image passed the store, object and data properties, OWL profile, open-world, input failure, revision and byte-preservation checks.");
} finally {
  rmSync(root, { recursive: true, force: true });
}
