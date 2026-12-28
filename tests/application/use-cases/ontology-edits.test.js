import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PreviewOntologyChange } from "../../../src/application/use-cases/preview-ontology-change/preview-ontology-change.ts";
import { ApplyOntologyChange } from "../../../src/application/use-cases/apply-ontology-change/apply-ontology-change.ts";
import { ReadOntology } from "../../../src/application/use-cases/read-ontology/read-ontology.ts";
import { N3TurtleParser } from "../../../src/infrastructure/turtle/n3-turtle-parser.ts";
import { N3TurtleWriter } from "../../../src/infrastructure/turtle/n3-turtle-writer.ts";

const seed = readFileSync(new URL("../../fixtures/online-store.ttl", import.meta.url), "utf8") + `
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
:related a owl:ObjectProperty ; rdfs:domain :Product ; rdfs:range :Product .
:back a owl:ObjectProperty ; rdfs:domain :Product ; rdfs:range :Product .
:price a owl:DatatypeProperty ; rdfs:domain :Product ; rdfs:range xsd:decimal .
# Preserve :Ebook and <https://example.com/store#Ebook>
:Product rdfs:label "https://example.com/store#Ebook" .
`;
const ns = "https://example.com/store#";
const ebook = ns + "Ebook", book = ns + "book", copy = ns + "copy", related = ns + "related", price = ns + "price";
const decimal = "http://www.w3.org/2001/XMLSchema#decimal";
const hash = document => createHash("sha256").update(document).digest("hex");
const type = { kind: "addType", iri: book, classIri: ebook };
const object = { kind: "addObjectAssertion", iri: book, propertyIri: related, objectIri: copy };
const amount = { kind: "addDataAssertion", iri: book, propertyIri: price, value: "17.95", datatypeIri: decimal };
const identity = { kind: "addDifferentFrom", iri: book, otherIri: copy };
const individuals = [{ kind: "addIndividual", iri: book }, { kind: "addIndividual", iri: copy }];
const expression = { kind: "addClassExpression", iri: ns + "Offer", equivalent: true, expression: {
  kind: "intersectionOf", members: [
    { kind: "class", iri: ebook },
    { kind: "complementOf", operand: { kind: "class", iri: ns + "PhysicalProduct" } },
    { kind: "restriction", propertyIri: price, restriction: { kind: "exact", count: 1, targetIri: decimal } },
  ],
} };
const batch = changes => ({ kind: "batch", changes });

function fixture(document = seed) {
  const writes = [], checks = [];
  const snapshot = () => ({ document, revision: hash(document) });
  const repository = {
    async load() { return { ok: true, value: snapshot() }; },
    async saveIfCurrent({ document: candidate, expectedRevision }) {
      expect(hash(document)).toBe(expectedRevision);
      writes.push(candidate);
      document = candidate;
      return { ok: true, value: hash(candidate) };
    },
  };
  const validator = { async check({ document }) {
    checks.push(document);
    return { ok: true, value: { profile: "passed", consistency: "passed", classSatisfiability: "passed", findings: [], unsatisfiableClasses: [] } };
  } };
  const dependencies = { repository, validator, parser: new N3TurtleParser(), writer: new N3TurtleWriter() };
  const proposal = change => ({ expectedRevision: hash(document), change, reason: "Store example" });
  return {
    snapshot, writes, checks,
    preview: change => new PreviewOntologyChange({ query: proposal(change), dependencies }).execute(),
    apply: (change, expectedCandidateRevision) => new ApplyOntologyChange({
      command: { ...proposal(change), expectedCandidateRevision }, dependencies,
    }).execute(),
    read: async () => (await new ReadOntology({ query: {}, dependencies }).execute()).value,
  };
}

test("ordered scenario previews are deterministic and apply validates once before one save", async () => {
  const f = fixture();
  const change = batch([...individuals, type, object, amount, identity]);
  const preview = await f.preview(change);
  expect(preview.ok).toBe(true);
  expect(await f.preview(change)).toEqual(preview);
  expect(f.writes).toHaveLength(0);
  expect(f.snapshot().document).toBe(seed);
  const saved = await f.apply(change, preview.value.candidateRevision);
  expect(saved.value.revision).toBe(preview.value.candidateRevision);
  expect(f.writes).toHaveLength(1);
  expect(f.checks).toEqual([f.writes[0], f.writes[0], f.writes[0]]);
  const { projection } = await f.read();
  expect(projection.individuals).toEqual([book, copy]);
  expect(projection.facts).toHaveLength(4);
  for (const fact of [type, object, amount, identity]) expect(projection.facts).toContainEqual(fact);
  expect((await f.apply({ ...identity, iri: copy, otherIri: book })).error.code).toBe("FACT_ALREADY_ASSERTED");
  expect((await f.apply({ kind: "removeEntity", iri: copy })).error.code).toBe("ENTITY_REFERENCED");
  const remove = [type, object, amount, identity].map(fact => ({ kind: "removeFact", fact }));
  expect((await f.apply(batch([...remove, { kind: "removeEntity", iri: copy }]))).ok).toBe(true);
  expect((await f.read()).projection.individuals).toEqual([book]);
  expect((await f.read()).projection.facts).toBeUndefined();
  expect(f.snapshot().document.startsWith(seed)).toBe(true);
});

test("negative object and data assertions remain distinct, including during removal", async () => {
  const f = fixture();
  const denials = [{ ...object, negative: true }, { ...amount, negative: true }];
  expect((await f.apply(batch([...individuals, ...denials]))).ok).toBe(true);
  const { projection } = await f.read();
  expect(f.snapshot().document).toContain("NegativePropertyAssertion");
  for (const fact of denials) expect(projection.facts).toContainEqual(fact);
  expect((await f.apply({ kind: "removeFact", fact: amount })).error.code).toBe("NOT_ASSERTED");
  expect((await f.apply(batch(denials.map(fact => ({ kind: "removeFact", fact }))))).ok).toBe(true);
  expect((await f.read()).projection.facts).toBeUndefined();
});

test("failed steps and invalid references reject the entire batch before validation", async () => {
  const f = fixture();
  for (const [change, code] of [
    [batch([]), "INVALID_USE_CASE_INPUT"],
    [batch([batch(individuals)]), "INVALID_USE_CASE_INPUT"],
    [batch(Array(33).fill(type)), "INVALID_USE_CASE_INPUT"],
    [batch([individuals[0], object]), "UNKNOWN_INDIVIDUAL"],
    [batch([...individuals, amount, amount]), "FACT_ALREADY_ASSERTED"],
    [batch([...individuals, { ...amount, propertyIri: related }]), "UNKNOWN_PROPERTY"],
    [batch([...individuals, { ...type, classIri: book }]), "UNKNOWN_CLASS"],
    [batch([...individuals, { kind: "removeFact", fact: type }]), "NOT_ASSERTED"],
    [{ kind: "addPropertyCharacteristic", iri: price, characteristic: "TransitiveProperty" }, "INVALID_PROPERTY_RULE"],
    [{ kind: "renameEntity", iri: ebook, newIri: price }, "IRI_IN_USE"],
    [{ kind: "removeEntity", iri: ns + "Product" }, "ENTITY_REFERENCED"],
  ]) expect((await f.apply(change)).error.code).toBe(code);
  expect(f.snapshot().document).toBe(seed);
  expect(f.checks).toHaveLength(0);
  expect(f.writes).toHaveLength(0);
});

test("nested rules round trip, survive renames and can be replaced or removed without losing other rules", async () => {
  const f = fixture();
  const characteristic = { kind: "addPropertyCharacteristic", iri: price, characteristic: "FunctionalProperty" };
  const relation = { kind: "addPropertyRelation", iri: related, relation: "subPropertyOf", otherIri: ns + "back" };
  const restriction = { kind: "addRestriction", iri: ebook, propertyIri: related, restriction: { kind: "max", count: 2 } };
  const definition = { kind: "addClass", iri: expression.iri };
  const rules = [expression, restriction, characteristic, relation];
  expect((await f.apply(batch([definition, ...rules]))).ok).toBe(true);
  const before = await f.read();
  for (const rule of rules) expect(before.projection.rules).toContainEqual(rule);
  expect(before.coverageWarnings).toHaveLength(1);
  const newIri = ns + "DigitalBook";
  const rename = { kind: "renameEntity", iri: ebook, newIri };
  expect((await f.apply(rename)).ok).toBe(true);
  expect(f.snapshot().document).toContain('# Preserve :Ebook and <https://example.com/store#Ebook>');
  expect(f.snapshot().document).toContain(':Product rdfs:label "https://example.com/store#Ebook" .');
  const renamed = await f.read();
  expect(renamed.projection.classes).not.toContain(ebook);
  expect(renamed.projection.classes).toContain(newIri);
  const current = renamed.projection.rules.find(r => r.kind === "addClassExpression");
  expect(current.expression.members[0].iri).toEqual(newIri);
  expect(renamed.projection.ruleDecisions).toContainEqual({ rule: current, reason: "Store example" });
  const changes = [current, characteristic, relation].map(rule => ({ kind: "removeRule", rule }));
  const replacement = { ...current, expression: { kind: "complementOf", operand: { kind: "class", iri: newIri } } };
  expect((await f.apply(batch([...changes, replacement]))).ok).toBe(true);
  const { projection } = await f.read();
  expect(projection.rules).toHaveLength(2);
  expect(projection.rules).toContainEqual({ ...restriction, iri: newIri });
  expect(projection.rules).toContainEqual(replacement);
  expect(projection.ruleDecisions).toHaveLength(2);
});

test("keys, ordered chains, enumerations and self restrictions round trip and detach independently", async () => {
  const f = fixture();
  const rules = [
    { kind: "addPropertyChain", iri: ns + "back", propertyIris: [related, related] },
    { kind: "addKey", iri: ebook, propertyIris: [related, price] },
    { kind: "addClassExpression", iri: ebook, expression: { kind: "oneOf", individualIris: [book, copy] } },
    { kind: "addRestriction", iri: ebook, propertyIri: related, restriction: { kind: "hasSelf" } },
  ];
  expect((await f.apply(batch([...individuals, ...rules]))).ok).toBe(true);
  const { projection } = await f.read();
  for (const rule of rules) expect(projection.rules).toContainEqual(rule);
  expect((await f.apply({ ...rules[1], propertyIris: [price, related] })).error.code).toBe("RULE_ALREADY_ASSERTED");
  expect((await f.apply({ kind: "removeEntity", iri: copy })).error.code).toBe("ENTITY_REFERENCED");
  expect((await f.apply(batch(rules.map(rule => ({ kind: "removeRule", rule }))))).ok).toBe(true);
  expect((await f.read()).projection.rules).toBeUndefined();
  expect((await f.read()).projection.ruleDecisions).toBeUndefined();
});

test("typed literal removal preserves neighboring values and refuses to detach shared blank nodes", async () => {
  const f = fixture(seed + `
:book a owl:NamedIndividual ; :price "17.95"^^xsd:decimal, 18.50 . # keep this
:Ebook rdfs:subClassOf _:r .
:DigitalProduct rdfs:subClassOf _:r .
_:r a owl:Restriction ; owl:onProperty :related ; owl:maxCardinality "2"^^xsd:nonNegativeInteger .
`);
  expect((await f.apply({ kind: "removeFact", fact: amount })).ok).toBe(true);
  expect(f.snapshot().document).toContain('18.50 . # keep this');
  const before = f.snapshot();
  const rule = (await f.read()).projection.rules[0];
  expect((await f.apply({ kind: "removeRule", rule })).error.code).toBe("UNSUPPORTED_EDIT");
  expect(f.snapshot()).toEqual(before);
});

test("a named equivalence can be removed in reverse and a property rename updates predicates without rewriting strings", async () => {
  const f = fixture(seed + `
:book a owl:NamedIndividual ; :related :copy .
:copy a owl:NamedIndividual .
:Product rdfs:comment ":related" .
`);
  const otherIri = ns + "Epublication";
  const pair = { kind: "addEquivalentClass", iri: ebook, otherIri };
  const newIri = ns + "bundledWith";
  const rename = { kind: "renameEntity", iri: related, newIri };
  expect((await f.apply(batch([{ kind: "addClass", iri: otherIri }, pair, rename]))).ok).toBe(true);
  const { projection } = await f.read();
  expect(projection.equivalentPairs).toEqual([[ebook, otherIri]]);
  expect(projection.facts).toContainEqual({ ...object, propertyIri: newIri });
  expect(f.snapshot().document).toContain(':Product rdfs:comment ":related" .');
  expect((await f.apply(batch([
    { kind: "removeEquivalentClass", iri: otherIri, otherIri: ebook },
    { kind: "removeEntity", iri: otherIri },
  ]))).ok).toBe(true);
  expect((await f.read()).projection.equivalentPairs).toBeUndefined();
});

test("design updates preserve other contexts, rewrite typed links on rename and keep reasons verbatim", async () => {
  const f = fixture();
  const product = ns + "Product", digital = ns + "DigitalProduct";
  const catalog = { kind: "defineAggregate", name: "Listing", context: "Catalog", rootIri: product, invariants: [] };
  const publication = { ...catalog, context: "Publishing", name: "Publication", rootIri: digital };
  const context = { kind: "defineContext", name: "Catalog", purpose: "List products." };
  const owner = { ...publication, kind: "updateAggregate", members: [{ iri: ebook, role: "entity" }],
    references: [{ targetContext: catalog.context, targetRootIri: product }], invariants: [ebook] };
  const change = batch([context, catalog, publication, owner,
    { ...context, kind: "updateContext", purpose: "Curate products." },
    { kind: "renameEntity", iri: ebook, newIri: ns + "Book" },
    { kind: "renameEntity", iri: product, newIri: ns + "Item" }]);
  const preview = await f.preview(change);
  expect(preview.ok).toBe(true);
  expect(await f.preview(change)).toEqual(preview);
  expect(f.snapshot().document).toBe(seed);
  const saved = await f.apply(change, preview.value.candidateRevision);
  expect(saved.value.revision).toBe(preview.value.candidateRevision);
  expect(f.writes).toEqual([f.checks[0]]);
  expect(f.writes[0]).toContain("# Preserve :Ebook and <https://example.com/store#Ebook>");
  const { projection, coverageWarnings } = await f.read();
  expect(coverageWarnings).toHaveLength(1); // The seed's unsupported rdfs:label only.
  expect(projection.contexts).toEqual([{ name: "Catalog", purpose: "Curate products.", reason: "Store example" }]);
  expect(projection.aggregates).toHaveLength(2);
  expect(projection.aggregates.find(a => a.context === "Publishing")).toEqual({
    context: "Publishing", name: "Publication", rootIri: digital, invariants: [ebook], reason: "Store example",
    members: [{ iri: ns + "Book", role: "entity" }], references: [{ targetContext: "Catalog", targetRootIri: ns + "Item" }],
  });
  const rejected = await f.apply({ kind: "removeEntity", iri: ns + "Book" });
  expect(rejected.error.code).toBe("ENTITY_REFERENCED");
  expect(f.writes).toHaveLength(1);
});

test("legacy aggregate annotations remain readable and update without losing other roles on the same root", async () => {
  const existing = name => ':Product <urn:lattice:aggregate> """' + JSON.stringify({
    context: name, name, invariants: ["Legacy rule"], reason: "Original"
  }) + '""" .';
  const original = seed + existing("First") + "\n" + existing("Second");
  const f = fixture(original);
  expect((await f.read()).projection.aggregates).toHaveLength(2);
  expect(f.snapshot().document).toBe(original);
  const update = { kind: "updateAggregate", name: "Renamed", rootIri: ns + "Product", context: "First",
    members: [], references: [], invariants: [] };
  const saved = await f.apply(update);
  expect(saved.ok).toBe(true);
  expect(f.writes[0]).toContain(existing("Second"));
  expect((await f.read()).projection.aggregates.map(a => a.name).sort()).toEqual(["Renamed", "Second"]);
});

test("design errors reject a batch before reasoning or saving", async () => {
  const f = fixture();
  const draft = { kind: "defineAggregate", context: "Catalog", name: "Listing", rootIri: ns + "Product", invariants: [] };
  const member = { iri: ebook, role: "entity" };
  const context = { kind: "defineContext", name: "Catalog", purpose: "Publishes products" };
  for (const [change, code] of [
    [context, "DUPLICATE_CONTEXT"],
    [{ ...context, name: "Other", kind: "updateContext" }, "UNKNOWN_CONTEXT"],
    [{ ...draft, kind: "updateAggregate", members: [], references: [] }, "UNKNOWN_AGGREGATE"],
    [{ ...draft, references: [{ targetContext: "Other", targetRootIri: ebook }] }, "INVALID_AGGREGATE_REFERENCE"],
    [{ ...draft, members: [member, member] }, "INVALID_DESIGN"],
    [{ ...draft, members: [{ ...member, iri: draft.rootIri }] }, "INVALID_DESIGN"],
    [{ ...draft, members: [{ ...member, iri: ns + "Missing" }] }, "UNKNOWN_CLASS"],
    [{ ...draft, members: [{ ...member, role: "table" }] }, "INVALID_USE_CASE_INPUT"],
    [batch([draft]), "INVALID_USE_CASE_INPUT"],
  ]) {
    const result = await f.apply(batch([context, change]));
    expect(result.error.code).toBe(code);
  }
  expect(f.writes).toEqual([]);
  expect(f.checks).toEqual([]);
  expect(f.snapshot().document).toBe(seed);
});

const legacy = readFileSync(new URL("../../fixtures/legacy-design.ttl", import.meta.url), "utf8");
const checkout = readFileSync(new URL("../../../examples/online-store-design/.lattice/ontology.ttl", import.meta.url), "utf8");
const order = { context: "Ordering", rootIri: ns + "Order" };
const payment = { context: "Payments", rootIri: ns + "Payment" };
const placed = { kind: "defineDomainEvent", iri: ns + "OrderPlaced", name: "OrderPlaced", ...order };
const place = { kind: "defineCommand", iri: ns + "PlaceOrder", name: "PlaceOrder", ...order, emits: [placed.iri] };
const pay = { kind: "defineCommand", iri: ns + "Pay", name: "Pay", ...payment, emits: [] };
const collect = { kind: "defineReaction", iri: ns + "Collect", name: "Collect", eventIri: placed.iri, commandIri: pay.iri };

test("migration and behavior form one reviewed revision and keep the legacy store's meaning", async () => {
  const f = fixture(legacy);
  const before = await f.read();
  const migration = { kind: "migrateDesign" };
  const change = batch([migration, placed, place, pay, collect]);
  const preview = await f.preview(change);
  expect(preview.ok).toBe(true);
  expect(preview).toEqual(await f.preview(change));
  expect(f.snapshot().document).toBe(legacy);
  const result = await f.apply(change, preview.value.candidateRevision);
  expect(result.value.revision).toBe(preview.value.candidateRevision);
  expect(f.writes).toHaveLength(1);
  const document = f.writes[0];
  expect(document).toContain("<urn:lattice:subscribesTo> <" + placed.iri + ">");
  expect(document).not.toContain('"version":2');
  expect(document).not.toContain('"version":1');
  expect(document.startsWith(legacy.slice(0, legacy.indexOf("lattice:design lattice:context")))).toBe(true);
  const { projection, coverageWarnings } = await f.read();
  expect(coverageWarnings).toEqual([]);
  expect(projection).toMatchObject(before.projection);
  expect(projection.commands).toHaveLength(2);
  expect(projection.events).toHaveLength(1);
  expect(projection.reactions[0]).toMatchObject({ eventIri: placed.iri, commandIri: pay.iri });
  expect(projection.individuals).toBeUndefined();
  expect((await f.apply(migration)).error.code).toBe("NO_LEGACY_DESIGN");
  const renamed = await f.apply({ kind: "renameEntity", iri: order.rootIri, newIri: ns + "Purchase" });
  expect(renamed.ok).toBe(true);
  expect((await f.read()).projection.events[0].rootIri).toBe(ns + "Purchase");
});

test("an edit promotes only its required legacy records, and native identities survive updates", async () => {
  const f = fixture(legacy);
  expect((await f.apply(batch([placed, place, pay, collect]))).ok).toBe(true);
  expect(f.writes[0]).toContain(":Cart lattice:aggregate");
  const updated = await f.apply(batch([
    { ...placed, kind: "updateDomainEvent", name: "Order accepted" },
    { ...place, kind: "updateCommand", name: "Accept order" },
    { ...collect, kind: "updateReaction", name: "Take payment" },
  ]));
  expect(updated.ok).toBe(true);
  const { projection } = await f.read();
  expect(projection.events[0].name).toBe("Order accepted");
  expect(projection.commands.find(c => c.iri === place.iri).emits).toEqual([placed.iri]);
  expect(projection.reactions[0].name).toBe("Take payment");
  const drop = iri => ({ kind: "removeBehavior", iri });
  for (const iri of [placed.iri, pay.iri]) expect((await f.apply(drop(iri))).error.code).toBe("ENTITY_REFERENCED");
  expect((await f.apply(batch([drop(collect.iri), drop(place.iri), drop(placed.iri), drop(pay.iri)]))).ok).toBe(true);
  expect((await f.read()).projection.reactions).toBeUndefined();
});

test("unknown endpoints, role conflicts and duplicate subscriptions fail before checking or saving", async () => {
  const f = fixture(legacy);
  for (const [change, code] of [
    [{ ...placed, rootIri: ns + "Missing" }, "UNKNOWN_AGGREGATE"],
    [{ ...placed, iri: order.rootIri }, "IRI_IN_USE"],
    [place, "UNKNOWN_DOMAIN_EVENT"],
    [batch([placed, collect]), "UNKNOWN_COMMAND"],
    [batch([placed, { ...place, ...payment }]), "EVENT_OWNER_MISMATCH"],
    [batch([placed, { ...place, emits: [placed.iri, placed.iri] }]), "DUPLICATE_BEHAVIOR"],
    [batch([placed, pay, collect, { ...collect, name: "Another", iri: ns + "Another" }]), "DUPLICATE_REACTION"],
    [batch([placed, { ...pay, kind: "updateCommand", iri: placed.iri }]), "UNKNOWN_BEHAVIOR"],
    [batch([placed, place, { ...placed, kind: "updateDomainEvent", ...payment }]), "EVENT_OWNER_MISMATCH"],
  ]) {
    const result = await f.apply(change);
    expect(result.error.code).toBe(code);
  }
  expect(f.checks).toHaveLength(0);
  expect(f.writes).toHaveLength(0);
  expect(f.snapshot().document).toBe(legacy);
});

test("native design statements are separate from business facts and malformed external edits fail closed", async () => {
  const f = fixture(checkout);
  const read = await f.read();
  expect(read.coverageWarnings).toEqual([]);
  expect(read.projection.classes).toHaveLength(10);
  expect(read.projection.objectProperties).toHaveLength(3);
  expect(read.projection.reactions.filter(r => r.eventIri === placed.iri)).toHaveLength(2);
  for (const document of [
    checkout + ":PlaceOrder a lattice:DomainEvent .",
    checkout.replace("lattice:handledBy :OrderAggregate ;", ""),
    checkout.replace("lattice:triggers :InitiatePayment", "lattice:triggers :OrderPlaced"),
    checkout.replace("lattice:subscribesTo :OrderPlaced", "lattice:subscribesTo :Unknown"),
    checkout + ":PlaceOrder lattice:handledBy :PaymentAggregate .",
  ]) {
    const invalid = fixture(document);
    expect(await invalid.read()).toBeUndefined();
    expect((await invalid.apply(pay)).ok).toBe(false);
    expect(invalid.writes).toHaveLength(0);
  }
});
