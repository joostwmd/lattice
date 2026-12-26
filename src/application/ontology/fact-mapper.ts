import { z } from "zod";
import { factKey, type Fact } from "../../domain/ontology/fact.js";
import { supportedDatatypes, type DataProperty, type ObjectProperty } from "../../domain/ontology/property.js";
import type { Assertion, RdfStatement } from "../ports/turtle-parser.js";
import { owl, rdfType } from "./rdf-vocabulary.js";
import { iri } from "./rule-schema.js";

export const factSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("addType"), iri, classIri: iri }),
  z.strictObject({ kind: z.literal("addObjectAssertion"), iri, propertyIri: iri, negative: z.literal(true).optional(), objectIri: iri }),
  z.strictObject({ kind: z.literal("addDataAssertion"), iri, propertyIri: iri, negative: z.literal(true).optional(),
    datatypeIri: z.enum(supportedDatatypes), value: z.string().max(8192).refine(s => s.isWellFormed()) }),
  z.strictObject({ kind: z.enum(["addSameAs", "addDifferentFrom"]), iri, otherIri: iri }),
]);

export function factAssertion(fact: Fact): Assertion {
  const subject = fact.iri;
  if ("otherIri" in fact) return { subject, predicate: owl + (fact.kind === "addSameAs" ? "sameAs" : "differentFrom"),
    object: { kind: "iri", value: fact.otherIri } };
  if ("classIri" in fact) return { subject, predicate: rdfType, object: { kind: "iri", value: fact.classIri } };
  const object: Assertion["object"] = "objectIri" in fact
    ? { kind: "iri", value: fact.objectIri } : { kind: "literal", value: fact.value, datatype: fact.datatypeIri };
  if (!fact.negative) return { subject, predicate: fact.propertyIri, object };
  return {
    subject: { kind: "blank", fields: [
      { predicate: rdfType, object: { kind: "iri", value: owl + "NegativePropertyAssertion" } },
      { predicate: owl + "sourceIndividual", object: { kind: "iri", value: subject } },
      { predicate: owl + "assertionProperty", object: { kind: "iri", value: fact.propertyIri } },
    ] },
    predicate: owl + (object.kind === "iri" ? "targetIndividual" : "targetValue"), object,
  };
}

function propertyFact({ iri, property, object }: {
  readonly iri: string; readonly property: ObjectProperty | DataProperty; readonly object: RdfStatement["object"];
}) {
  const propertyIri = property.iri;
  if ("rangeIri" in property && object.kind === "iri") {
    return { kind: "addObjectAssertion" as const, iri, propertyIri, objectIri: object.value };
  }
  if ("datatypeIri" in property && object.kind === "literal" && !object.language) {
    const datatypeIri = supportedDatatypes.find(d => d === object.datatype);
    if (datatypeIri) return { kind: "addDataAssertion" as const, iri, propertyIri, value: object.value, datatypeIri };
  }
}

export type FactObserver = (input: { readonly fact: Fact; readonly statement: RdfStatement }) => void;

export function readFacts({ statements, consumed, classes, properties, onFact }: {
  readonly onFact?: FactObserver | undefined;
  readonly statements: readonly RdfStatement[];
  readonly consumed: Set<RdfStatement>;
  readonly classes: ReadonlySet<string>;
  readonly properties: ReadonlyMap<string, ObjectProperty | DataProperty>;
}) {
  const individuals = new Set<string>();
  const facts = new Map<string, Fact>();
  function record({ fact, statement }: { readonly fact: Fact; readonly statement: RdfStatement }) {
    if (!factSchema.safeParse(fact).success) return false;
    individuals.add(fact.iri);
    if ("otherIri" in fact) individuals.add(fact.otherIri);
    if ("objectIri" in fact) individuals.add(fact.objectIri);
    facts.set(factKey(fact), fact);
    consumed.add(statement);
    onFact?.({ fact, statement });
    return true;
  }
  const blocks = Map.groupBy(statements.filter(s => s.subject.kind === "blank"), s => s.subject.value);
  for (const block of blocks.values()) {
    if (block.length !== 4) continue;
    const fields = new Map(block.map(s => [s.predicate, s]));
    const type = fields.get(rdfType)?.object;
    const source = fields.get(owl + "sourceIndividual")?.object;
    const predicate = fields.get(owl + "assertionProperty")?.object;
    if (type?.kind !== "iri" || type.value !== owl + "NegativePropertyAssertion"
      || source?.kind !== "iri" || predicate?.kind !== "iri") continue;
    const property = properties.get(predicate.value);
    if (!property) continue;
    const statement = fields.get(owl + ("rangeIri" in property ? "targetIndividual" : "targetValue"));
    if (!statement) continue;
    const value = propertyFact({ iri: source.value, property, object: statement.object });
    if (value && record({ fact: { ...value, negative: true }, statement })) {
      for (const item of block) consumed.add(item);
    }
  }
  for (const statement of statements) {
    const { subject, predicate, object } = statement;
    if (consumed.has(statement) || subject.kind !== "iri") continue;
    const iri = subject.value;
    const property = properties.get(predicate);
    let fact: Fact | undefined;
    if (predicate === rdfType && object.kind === "iri" && object.value === owl + "NamedIndividual") {
      individuals.add(iri);
      consumed.add(statement);
      continue;
    }
    if (predicate === rdfType && object.kind === "iri" && classes.has(object.value)) {
      fact = { kind: "addType", iri, classIri: object.value };
    } else if (property) {
      fact = propertyFact({ iri, property, object });
    } else if (object.kind === "iri" && (predicate === owl + "sameAs" || predicate === owl + "differentFrom")) {
      fact = { kind: predicate === owl + "sameAs" ? "addSameAs" : "addDifferentFrom", iri, otherIri: object.value };
    }
    if (fact) record({ fact, statement });
  }
  return {
    ...(individuals.size ? { individuals: [...individuals].sort() } : {}),
    ...(facts.size ? { facts: [...facts.keys()].sort().map(key => facts.get(key)!) } : {}),
  };
}
