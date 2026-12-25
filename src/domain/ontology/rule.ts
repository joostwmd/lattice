import { LatticeError } from "../errors.js";
import { supportedDatatypes, type DataProperty, type ObjectProperty } from "./property.js";

export type Restriction =
  | { readonly kind: "min" | "max" | "exact"; readonly count: number; readonly targetIri?: string | undefined }
  | { readonly kind: "someValuesFrom" | "allValuesFrom"; readonly targetIri: string }
  | { readonly kind: "hasValue"; readonly value:
      | { readonly kind: "iri"; readonly value: string }
      | { readonly kind: "literal"; readonly value: string; readonly datatypeIri: DataProperty["datatypeIri"] } };

export type Rule =
  | { readonly kind: "addRestriction"; readonly iri: string; readonly propertyIri: string;
      readonly restriction: Restriction; readonly equivalent?: boolean | undefined }
  | { readonly kind: "addInverseOf"; readonly iri: string; readonly inverseIri: string }
  | { readonly kind: "defineClassExpression"; readonly iri: string; readonly operator: "unionOf" | "intersectionOf";
      readonly memberIris: readonly string[] };

export type RuleDecision = { readonly rule: Rule; readonly reason: string };

export function ruleKey(rule: Rule) {
  switch (rule.kind) {
    case "addInverseOf": return JSON.stringify([rule.kind, ...[rule.iri, rule.inverseIri].sort()]);
    case "defineClassExpression": return JSON.stringify([rule.kind, rule.iri, rule.operator, ...rule.memberIris.toSorted()]);
    case "addRestriction": {
      const r = rule.restriction;
      const args = r.kind === "hasValue"
        ? [r.value.kind, r.value.value, r.value.kind === "literal" ? r.value.datatypeIri : null]
        : [r.targetIri, "count" in r ? r.count : null];
      return JSON.stringify([rule.kind, rule.iri, rule.propertyIri, !!rule.equivalent, r.kind, ...args]);
    }
  }
}

export function checkRule({ rule, classes, properties }: {
  readonly rule: Rule;
  readonly classes: ReadonlySet<string>;
  readonly properties: ReadonlyMap<string, DataProperty | ObjectProperty>;
}) {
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
  if (r.kind === "hasValue") {
    if (data !== (r.value.kind === "literal") ||
        (r.value.kind === "literal" && !supportedDatatypes.includes(r.value.datatypeIri))) {
      throw new LatticeError({ code: "INVALID_RESTRICTION" });
    }
  } else if (r.targetIri !== undefined) {
    if (data && !supportedDatatypes.some(type => type === r.targetIri)) throw new LatticeError({ code: "UNSUPPORTED_DATATYPE" });
    if (!data && !classes.has(r.targetIri)) throw new LatticeError({ code: "UNKNOWN_CLASS" });
  }
}
