import { LatticeError } from "../errors.js";
import { supportedDatatypes, type DataProperty, type ObjectProperty } from "./property.js";

export type Restriction =
  | { readonly kind: "hasSelf" }
  | { readonly kind: "min" | "max" | "exact"; readonly count: number; readonly targetIri?: string | undefined }
  | { readonly kind: "someValuesFrom" | "allValuesFrom"; readonly targetIri: string }
  | { readonly kind: "hasValue"; readonly value:
      | { readonly kind: "iri"; readonly value: string }
      | { readonly kind: "literal"; readonly value: string; readonly datatypeIri: DataProperty["datatypeIri"] } };

export type Expression =
  | { readonly kind: "oneOf"; readonly individualIris: readonly string[] }
  | { readonly kind: "class"; readonly iri: string }
  | { readonly kind: "restriction"; readonly propertyIri: string; readonly restriction: Restriction }
  | { readonly kind: "complementOf"; readonly operand: Expression }
  | { readonly kind: "intersectionOf" | "unionOf"; readonly members: readonly Expression[] };

export const characteristics = ["FunctionalProperty", "InverseFunctionalProperty", "TransitiveProperty",
  "SymmetricProperty", "AsymmetricProperty", "ReflexiveProperty", "IrreflexiveProperty"] as const;
export const relations = ["subPropertyOf", "equivalentProperty", "propertyDisjointWith"] as const;

export type Rule =
  | { readonly kind: "addKey" | "addPropertyChain"; readonly iri: string; readonly propertyIris: readonly string[] }
  | { readonly kind: "addPropertyCharacteristic"; readonly iri: string; readonly characteristic: typeof characteristics[number] }
  | { readonly kind: "addPropertyRelation"; readonly iri: string; readonly relation: typeof relations[number]; readonly otherIri: string }
  | { readonly kind: "addClassExpression"; readonly iri: string; readonly expression: Expression; readonly equivalent?: boolean | undefined }
  | { readonly kind: "addRestriction"; readonly iri: string; readonly propertyIri: string;
      readonly restriction: Restriction; readonly equivalent?: boolean | undefined }
  | { readonly kind: "addInverseOf"; readonly iri: string; readonly inverseIri: string }
  | { readonly kind: "defineClassExpression"; readonly iri: string; readonly operator: "unionOf" | "intersectionOf";
      readonly memberIris: readonly string[] };

export type RuleDecision = { readonly rule: Rule; readonly reason: string };

function expressionKey(expression: Expression): unknown {
  switch (expression.kind) {
    case "class": return expression.iri;
    case "oneOf": return [expression.kind, ...expression.individualIris.toSorted()];
    case "restriction": return ruleKey({ ...expression, kind: "addRestriction", iri: "" });
    case "complementOf": return [expression.kind, expressionKey(expression.operand)];
    default: {
      const members = expression.members.map(expressionKey);
      return [expression.kind, ...members.sort((a, b) => {
        const left = JSON.stringify(a), right = JSON.stringify(b);
        return left < right ? -1 : left === right ? 0 : 1;
      })];
    }
  }
}

export function ruleKey(rule: Rule): string {
  switch (rule.kind) {
    case "addKey": return JSON.stringify([rule.kind, rule.iri, ...rule.propertyIris.toSorted()]);
    case "addPropertyChain": return JSON.stringify([rule.kind, rule.iri, ...rule.propertyIris]);
    case "addPropertyCharacteristic": return JSON.stringify([rule.kind, rule.iri, rule.characteristic]);
    case "addPropertyRelation": {
      const pair = [rule.iri, rule.otherIri];
      return JSON.stringify([rule.relation, ...(rule.relation === "subPropertyOf" ? pair : pair.sort())]);
    }
    case "addClassExpression": {
      const e = rule.expression;
      if (rule.equivalent && "members" in e && e.members.every(m => m.kind === "class")) {
        return ruleKey({ kind: "defineClassExpression", iri: rule.iri, operator: e.kind, memberIris: e.members.map(m => m.iri) });
      }
      return JSON.stringify([rule.kind, rule.iri, !!rule.equivalent, expressionKey(e)]);
    }
    case "addInverseOf": return JSON.stringify([rule.kind, ...[rule.iri, rule.inverseIri].sort()]);
    case "defineClassExpression": return JSON.stringify([rule.kind, rule.iri, rule.operator, ...rule.memberIris.toSorted()]);
    case "addRestriction": {
      const r = rule.restriction;
      const args = r.kind === "hasSelf" ? [] : r.kind === "hasValue"
        ? [r.value.kind, r.value.value, r.value.kind === "literal" ? r.value.datatypeIri : null]
        : [r.targetIri, "count" in r ? r.count : null];
      return JSON.stringify([rule.kind, rule.iri, rule.propertyIri, !!rule.equivalent, r.kind, ...args]);
    }
  }
}

export function checkRule({ rule, classes, properties, individuals }: {
  readonly individuals?: ReadonlySet<string> | undefined;
  readonly rule: Rule;
  readonly classes: ReadonlySet<string>;
  readonly properties: ReadonlyMap<string, DataProperty | ObjectProperty>;
}) {
  if ("propertyIris" in rule) {
    if (rule.kind === "addKey" && !classes.has(rule.iri)) throw new LatticeError({ code: "UNKNOWN_CLASS" });
    if (rule.kind === "addKey" && new Set(rule.propertyIris).size !== rule.propertyIris.length) {
      throw new LatticeError({ code: "INVALID_PROPERTY_RULE" });
    }
    const references = rule.kind === "addKey" ? rule.propertyIris : [rule.iri, ...rule.propertyIris];
    for (const iri of references) {
      const p = properties.get(iri);
      if (!p) throw new LatticeError({ code: "UNKNOWN_PROPERTY" });
      if (rule.kind === "addPropertyChain" && "datatypeIri" in p) throw new LatticeError({ code: "INVALID_PROPERTY_RULE" });
    }
    return;
  }
  if (rule.kind === "addPropertyCharacteristic" || rule.kind === "addPropertyRelation") {
    const property = properties.get(rule.iri);
    if (!property) throw new LatticeError({ code: "UNKNOWN_PROPERTY" });
    if (rule.kind === "addPropertyCharacteristic") {
      if (rule.characteristic !== "FunctionalProperty" && "datatypeIri" in property) throw new LatticeError({ code: "INVALID_PROPERTY_RULE" });
    } else {
      const other = properties.get(rule.otherIri);
      if (!other) throw new LatticeError({ code: "UNKNOWN_PROPERTY" });
      if (property === other || ("datatypeIri" in property) !== ("datatypeIri" in other)) {
        throw new LatticeError({ code: "INVALID_PROPERTY_RULE" });
      }
    }
    return;
  }
  if (rule.kind === "addInverseOf") {
    const left = properties.get(rule.iri);
    const right = properties.get(rule.inverseIri);
    if (!left || !right) throw new LatticeError({ code: "UNKNOWN_PROPERTY" });
    if (left === right || !("rangeIri" in left) || !("rangeIri" in right)) {
      throw new LatticeError({ code: "INVALID_INVERSE" });
    }
    return;
  }
  if (!classes.has(rule.iri)) throw new LatticeError({ code: "UNKNOWN_CLASS" });
  if (rule.kind === "addClassExpression") {
    const { iri, expression } = rule;
    if (expression.kind === "class" || expression.kind === "restriction") throw new LatticeError({ code: "INVALID_EXPRESSION" });
    let count = 0;
    function visit({ node, depth }: { readonly node: Expression; readonly depth: number }): void {
      if (++count > 128 || depth > 8) throw new LatticeError({ code: "INVALID_EXPRESSION" });
      if (node.kind === "oneOf") {
        if (new Set(node.individualIris).size !== node.individualIris.length) throw new LatticeError({ code: "INVALID_EXPRESSION" });
        if (node.individualIris.some(iri => !individuals?.has(iri))) throw new LatticeError({ code: "UNKNOWN_INDIVIDUAL" });
      } else if (node.kind === "class") {
        if (!classes.has(node.iri)) throw new LatticeError({ code: "UNKNOWN_CLASS" });
        if (node.iri === iri) throw new LatticeError({ code: "INVALID_EXPRESSION" });
      } else if (node.kind === "restriction") {
        checkRule({ rule: { ...node, kind: "addRestriction", iri }, classes, properties });
      } else if (node.kind === "complementOf") visit({ node: node.operand, depth: depth + 1 });
      else {
        for (const member of node.members) visit({ node: member, depth: depth + 1 });
        if (node.members.length < 2 || new Set(node.members.map(m => JSON.stringify(expressionKey(m)))).size !== node.members.length) {
          throw new LatticeError({ code: "INVALID_EXPRESSION" });
        }
      }
    }
    visit({ node: expression, depth: 1 });
    return;
  }
  if (rule.kind === "defineClassExpression") {
    const members = new Set(rule.memberIris);
    if (members.size !== rule.memberIris.length || members.size < 2 || members.has(rule.iri)) {
      throw new LatticeError({ code: "INVALID_EXPRESSION" });
    }
    if (rule.memberIris.some(iri => !classes.has(iri))) throw new LatticeError({ code: "UNKNOWN_CLASS" });
    return;
  }
  const property = properties.get(rule.propertyIri);
  if (!property) throw new LatticeError({ code: "UNKNOWN_PROPERTY" });
  const data = "datatypeIri" in property;
  const r = rule.restriction;
  if ("count" in r && (!Number.isInteger(r.count) || r.count < 0 || r.count > 2147483647)) {
    throw new LatticeError({ code: "INVALID_RESTRICTION" });
  }
  if (r.kind === "hasSelf") {
    if (data) throw new LatticeError({ code: "INVALID_RESTRICTION" });
  } else if (r.kind === "hasValue") {
    if (data !== (r.value.kind === "literal") ||
        (r.value.kind === "literal" && !supportedDatatypes.includes(r.value.datatypeIri))) {
      throw new LatticeError({ code: "INVALID_RESTRICTION" });
    }
  } else if (r.targetIri !== undefined) {
    if (data && !supportedDatatypes.some(type => type === r.targetIri)) throw new LatticeError({ code: "UNSUPPORTED_DATATYPE" });
    if (!data && !classes.has(r.targetIri)) throw new LatticeError({ code: "UNKNOWN_CLASS" });
  }
}
