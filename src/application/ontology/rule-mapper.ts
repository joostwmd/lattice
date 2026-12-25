import { checkRule, ruleKey, type Rule, type Restriction } from "../../domain/ontology/rule.js";
import { xsd, supportedDatatypes, type DataProperty, type ObjectProperty } from "../../domain/ontology/property.js";
import { LatticeError } from "../../domain/errors.js";
import type { Assertion, AssertionTerm, RdfStatement } from "../ports/turtle-parser.js";
import { owl, rdf, rdfType, rdfs } from "./rdf-vocabulary.js";
import { ruleSchema } from "./rule-schema.js";

const cardinalities = {
  min: ["minCardinality", "minQualifiedCardinality"],
  max: ["maxCardinality", "maxQualifiedCardinality"],
  exact: ["cardinality", "qualifiedCardinality"],
} as const;
const integer = xsd + "nonNegativeInteger";

export function ruleAssertion({ rule, statements }: {
  readonly rule: Rule; readonly statements: readonly RdfStatement[];
}): Assertion {
  const subject = rule.iri;
  if (rule.kind === "addInverseOf") {
    return { subject, predicate: owl + "inverseOf", object: { kind: "iri", value: rule.inverseIri } };
  }
  const fields: { predicate: string; object: AssertionTerm }[] = [];
  if (rule.kind === "defineClassExpression") {
    fields.push({ predicate: rdfType, object: { kind: "iri", value: owl + "Class" } },
      { predicate: owl + rule.operator, object: { kind: "list", items: rule.memberIris } });
  } else {
    fields.push({ predicate: rdfType, object: { kind: "iri", value: owl + "Restriction" } },
      { predicate: owl + "onProperty", object: { kind: "iri", value: rule.propertyIri } });
    const r = rule.restriction;
    if ("count" in r) {
      const predicate = owl + cardinalities[r.kind][r.targetIri ? 1 : 0];
      fields.push({ predicate, object: { kind: "literal", value: String(r.count), datatype: integer } });
      if (r.targetIri) {
        const data = statements.some(s => s.subject.kind === "iri" && s.subject.value === rule.propertyIri &&
          s.predicate === rdfType && s.object.kind === "iri" && s.object.value === owl + "DatatypeProperty");
        fields.push({ predicate: owl + (data ? "onDataRange" : "onClass"), object: { kind: "iri", value: r.targetIri } });
      }
    } else if (r.kind === "hasValue") {
      const object = r.value.kind === "iri" ? r.value
        : { kind: "literal" as const, value: r.value.value, datatype: r.value.datatypeIri };
      fields.push({ predicate: owl + r.kind, object });
    } else {
      fields.push({ predicate: owl + r.kind, object: { kind: "iri", value: r.targetIri } });
    }
  }
  const equivalent = rule.kind === "defineClassExpression" || rule.equivalent;
  return { subject, predicate: equivalent ? owl + "equivalentClass" : rdfs + "subClassOf", object: { kind: "blank", fields } };
}

type Blocks = ReadonlyMap<string, readonly RdfStatement[]>;
type Fields = ReadonlyMap<string, RdfStatement["object"]>;

export function readRules({ statements, classes, properties, consumed }: {
  readonly statements: readonly RdfStatement[];
  readonly classes: ReadonlySet<string>;
  readonly properties: ReadonlyMap<string, DataProperty | ObjectProperty>;
  readonly consumed: Set<RdfStatement>;
}) {
  const blocks = Map.groupBy(statements.filter(s => s.subject.kind === "blank"), s => s.subject.value);
  const rules = new Map<string, Rule>();
  for (const statement of statements) {
    const { subject, predicate, object } = statement;
    if (subject.kind !== "iri") continue;
    const iri = subject.value;
    const used = [statement];
    let candidate: unknown;
    if (predicate === owl + "inverseOf" && object.kind === "iri") {
      candidate = { kind: "addInverseOf", iri, inverseIri: object.value };
    } else if (object.kind === "blank" && (predicate === rdfs + "subClassOf" || predicate === owl + "equivalentClass")) {
      const fields = fieldsOf({ id: object.value, blocks, used });
      if (!fields) continue;
      const equivalent = predicate === owl + "equivalentClass";
      const operator = fields.has(owl + "unionOf") ? "unionOf" : "intersectionOf";
      const list = fields.get(owl + operator);
      if (equivalent && list && fields.size === 1) {
        candidate = { kind: "defineClassExpression", iri, operator, memberIris: members({ list, blocks, used }) };
      } else {
        const property = fields.get(owl + "onProperty");
        if (property?.kind !== "iri") continue;
        const definition = properties.get(property.value);
        if (!definition) continue;
        const restriction = readRestriction({ fields, data: "datatypeIri" in definition });
        candidate = { kind: "addRestriction", iri, propertyIri: property.value, restriction, ...(equivalent ? { equivalent } : {}) };
      }
    } else continue;
    const parsed = ruleSchema.safeParse(candidate);
    if (!parsed.success) continue;
    const rule = parsed.data;
    try {
      checkRule({ rule, classes, properties });
    } catch (cause) {
      if (cause instanceof LatticeError) continue;
      throw cause;
    }
    rules.set(ruleKey(rule), rule);
    for (const item of used) consumed.add(item);
  }
  return [...rules.keys()].sort().map(key => rules.get(key)!);
}

// Only consume fully understood anonymous expressions. Unrecognized statements
// remain in the original Turtle and contribute to coverage warnings.
function fieldsOf({ id, blocks, used }: { readonly id: string; readonly blocks: Blocks; readonly used: RdfStatement[] }) {
  const fields = new Map<string, RdfStatement["object"]>();
  for (const statement of blocks.get(id) ?? []) {
    const { predicate, object } = statement;
    if (fields.has(predicate)) return;
    fields.set(predicate, object);
    used.push(statement);
  }
  const type = fields.get(rdfType);
  if (type) {
    const expected = fields.has(owl + "onProperty") ? "Restriction" : "Class";
    if (type.kind !== "iri" || type.value !== owl + expected) return;
    fields.delete(rdfType);
  }
  return fields;
}

function members({ list, blocks, used }: {
  readonly list: RdfStatement["object"]; readonly blocks: Blocks; readonly used: RdfStatement[];
}) {
  const items: string[] = [];
  const seen = new Set<string>();
  let cursor = list;
  while (cursor.kind === "blank") {
    if (seen.has(cursor.value) || items.length >= 128) return;
    seen.add(cursor.value);
    const fields = fieldsOf({ id: cursor.value, blocks, used });
    const first = fields?.get(rdf + "first");
    const next = fields?.get(rdf + "rest");
    if (fields?.size !== 2 || first?.kind !== "iri" || !next) return;
    items.push(first.value);
    cursor = next;
  }
  return cursor.kind === "iri" && cursor.value === rdf + "nil" ? items : undefined;
}

function readRestriction({ fields, data }: { readonly fields: Fields; readonly data: boolean }): Restriction | undefined {
  if (fields.size === 2) {
    for (const kind of ["someValuesFrom", "allValuesFrom"] as const) {
      const target = fields.get(owl + kind);
      if (target?.kind === "iri") return { kind, targetIri: target.value };
    }
    const term = fields.get(owl + "hasValue");
    if (term?.kind === "iri") return { kind: "hasValue", value: term };
    if (term?.kind === "literal") {
      const datatypeIri = supportedDatatypes.find(iri => iri === term.datatype);
      if (datatypeIri) return { kind: "hasValue", value: { kind: "literal", value: term.value, datatypeIri } };
    }
  }
  const target = fields.get(owl + (data ? "onDataRange" : "onClass"));
  if (fields.size !== (target ? 3 : 2) || (target && target.kind !== "iri")) return;
  for (const kind of ["min", "max", "exact"] as const) {
    const count = fields.get(owl + cardinalities[kind][target ? 1 : 0]);
    if (count?.kind === "literal" && count.datatype === integer && /^\+?\d+$/.test(count.value)) {
      return { kind, count: Number(count.value), ...(target ? { targetIri: target.value } : {}) };
    }
  }
}
