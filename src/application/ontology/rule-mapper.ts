import { characteristics, relations, checkRule, ruleKey, type Expression, type Rule, type Restriction } from "../../domain/ontology/rule.js";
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

function expressionTerm({ node, statements }: { readonly node: Expression; readonly statements: readonly RdfStatement[] }): AssertionTerm {
  if (node.kind === "class") return { kind: "iri", value: node.iri };
  if (node.kind === "restriction") {
    return ruleAssertion({ rule: { ...node, kind: "addRestriction", iri: "" }, statements }).object;
  }
  const object: AssertionTerm = node.kind === "oneOf" ? { kind: "list", items: node.individualIris }
    : node.kind === "complementOf"
    ? expressionTerm({ node: node.operand, statements })
    : { kind: "list", items: node.members.map(member => expressionTerm({ node: member, statements })) };
  return { kind: "blank", fields: [
    { predicate: rdfType, object: { kind: "iri", value: owl + "Class" } },
    { predicate: owl + node.kind, object },
  ] };
}

function relationIri({ relation }: { readonly relation: typeof relations[number] }) {
  return (relation === "subPropertyOf" ? rdfs : owl) + relation;
}

export function ruleAssertion({ rule, statements }: {
  readonly rule: Rule; readonly statements: readonly RdfStatement[];
}): Assertion {
  const subject = rule.iri;
  if ("propertyIris" in rule) {
    return { subject, predicate: owl + (rule.kind === "addKey" ? "hasKey" : "propertyChainAxiom"),
      object: { kind: "list", items: rule.propertyIris } };
  }
  if (rule.kind === "addPropertyCharacteristic") {
    return { subject, predicate: rdfType, object: { kind: "iri", value: owl + rule.characteristic } };
  }
  if (rule.kind === "addPropertyRelation") {
    return { subject, predicate: relationIri(rule), object: { kind: "iri", value: rule.otherIri } };
  }
  if (rule.kind === "addClassExpression") {
    return { subject, predicate: rule.equivalent ? owl + "equivalentClass" : rdfs + "subClassOf",
      object: expressionTerm({ node: rule.expression, statements }) };
  }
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
    } else if (r.kind === "hasSelf") {
      fields.push({ predicate: owl + "hasSelf", object: { kind: "literal", value: "true", datatype: xsd + "boolean" } });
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

export function readRules({ statements, classes, properties, consumed, onRule, individuals }: {
  readonly individuals: ReadonlySet<string>;
  readonly statements: readonly RdfStatement[];
  readonly classes: ReadonlySet<string>;
  readonly properties: ReadonlyMap<string, DataProperty | ObjectProperty>;
  readonly consumed: Set<RdfStatement>;
  readonly onRule?: ((input: { readonly rule: Rule; readonly statement: RdfStatement }) => void) | undefined;
}) {
  const blocks = Map.groupBy(statements.filter(s => s.subject.kind === "blank"), s => s.subject.value);
  const rules = new Map<string, Rule>();
  for (const statement of statements) {
    const { subject, predicate, object } = statement;
    if (subject.kind !== "iri") continue;
    const iri = subject.value;
    const used = [statement];
    let candidate: unknown;
    const relation = relations.find(relation => relationIri({ relation }) === predicate);
    if (predicate === owl + "hasKey" || predicate === owl + "propertyChainAxiom") {
      const items = members({ list: object, blocks, used });
      if (!items?.every(item => item.kind === "iri")) continue;
      candidate = { kind: predicate === owl + "hasKey" ? "addKey" : "addPropertyChain", iri,
        propertyIris: items.map(item => item.value) };
    } else if (predicate === rdfType && object.kind === "iri") {
      const characteristic = characteristics.find(name => owl + name === object.value);
      if (!characteristic) continue;
      candidate = { kind: "addPropertyCharacteristic", iri, characteristic };
    } else if (relation && object.kind === "iri") {
      candidate = { kind: "addPropertyRelation", iri, relation, otherIri: object.value };
    } else if (predicate === owl + "inverseOf" && object.kind === "iri") {
      candidate = { kind: "addInverseOf", iri, inverseIri: object.value };
    } else if (object.kind === "blank" && (predicate === rdfs + "subClassOf" || predicate === owl + "equivalentClass")) {
      const equivalent = predicate === owl + "equivalentClass";
      const expression = readExpression({ term: object, blocks, used, properties, depth: 1 });
      if (!expression) continue;
      if (expression.kind === "restriction") {
        candidate = { ...expression, kind: "addRestriction", iri, ...(equivalent ? { equivalent } : {}) };
      } else if (equivalent && "members" in expression && expression.members.every(m => m.kind === "class")) {
        candidate = { kind: "defineClassExpression", iri, operator: expression.kind, memberIris: expression.members.map(m => m.iri) };
      } else {
        candidate = { kind: "addClassExpression", iri, expression, ...(equivalent ? { equivalent } : {}) };
      }
    } else continue;
    const parsed = ruleSchema.safeParse(candidate);
    if (!parsed.success) continue;
    const rule = parsed.data;
    try {
      checkRule({ rule, classes, properties, individuals });
    } catch (cause) {
      if (cause instanceof LatticeError) continue;
      throw cause;
    }
    onRule?.({ rule, statement });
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

function readExpression({ term, blocks, used, properties, depth }: {
  readonly term: RdfStatement["object"]; readonly blocks: Blocks; readonly used: RdfStatement[]; readonly depth: number;
  readonly properties: ReadonlyMap<string, DataProperty | ObjectProperty>;
}): Expression | undefined {
  if (depth > 8 || used.length > 1024) return;
  if (term.kind === "iri") return { kind: "class", iri: term.value };
  if (term.kind !== "blank") return;
  const fields = fieldsOf({ id: term.value, blocks, used });
  if (!fields) return;
  const property = fields.get(owl + "onProperty");
  if (property?.kind === "iri") {
    const definition = properties.get(property.value);
    if (!definition) return;
    const restriction = readRestriction({ fields, data: "datatypeIri" in definition });
    if (restriction) return { kind: "restriction", propertyIri: property.value, restriction };
    return;
  }
  if (fields.size !== 1) return;
  const enumeration = fields.get(owl + "oneOf");
  if (enumeration) {
    const items = members({ list: enumeration, blocks, used });
    if (items?.every(item => item.kind === "iri")) return { kind: "oneOf", individualIris: items.map(item => item.value) };
    return;
  }
  const child = fields.get(owl + "complementOf");
  if (child) {
    const operand = readExpression({ term: child, blocks, used, properties, depth: depth + 1 });
    return operand && { kind: "complementOf", operand };
  }
  const kind = fields.has(owl + "unionOf") ? "unionOf" : "intersectionOf";
  const list = fields.get(owl + kind);
  if (!list) return;
  const items = members({ list, blocks, used });
  if (!items) return;
  const children: Expression[] = [];
  for (const item of items) {
    const node = readExpression({ term: item, blocks, used, properties, depth: depth + 1 });
    if (!node) return;
    children.push(node);
  }
  return { kind, members: children };
}

function members({ list, blocks, used }: {
  readonly list: RdfStatement["object"]; readonly blocks: Blocks; readonly used: RdfStatement[];
}) {
  const items: RdfStatement["object"][] = [];
  const seen = new Set<string>();
  let cursor = list;
  while (cursor.kind === "blank") {
    if (seen.has(cursor.value) || items.length >= 128) return;
    seen.add(cursor.value);
    const fields = fieldsOf({ id: cursor.value, blocks, used });
    const first = fields?.get(rdf + "first");
    const next = fields?.get(rdf + "rest");
    if (fields?.size !== 2 || !first || !next) return;
    items.push(first);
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
    const self = fields.get(owl + "hasSelf");
    if (self?.kind === "literal" && self.datatype === xsd + "boolean" && ["true", "1"].includes(self.value)) {
      return { kind: "hasSelf" };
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
