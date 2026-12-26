import { ArrowUpRight } from "lucide-react";
import { ruleKey, type Rule, type Expression } from "../../../domain/ontology/rule";
import type { Inferences } from "../../../application/ports/ontology-validator";
import type { Model } from "./model-client";
import { describeRelation, terms } from "./terminology";
import { iriLabel } from "./iri-label";

type LinkProps = {
  readonly model: Model;
  readonly selection: string | null;
  readonly choose: (input: { readonly iri: string }) => void;
};

const ruleGroups = {
  quantity: terms.quantity,
  constraint: terms.constraint,
  inverse: { label: "Reverse relationships", technical: terms.inverse.technical },
  other: { label: "Model rules", technical: "OWL axioms" },
};

function groupFor(rule: Rule) {
  if (rule.kind === "addRestriction") return "count" in rule.restriction ? "quantity" : "constraint";
  return rule.kind === "addInverseOf" ? "inverse" : "other";
}

export function RuleDetails({ model, selection, choose }: LinkProps) {
  const rules = model.projection.rules?.filter(rule => !selection || rule.iri === selection ||
    ("propertyIris" in rule && rule.propertyIris.includes(selection)) ||
    (rule.kind === "addPropertyRelation" && rule.otherIri === selection) ||
    (rule.kind === "addInverseOf" && rule.inverseIri === selection) ||
    (rule.kind === "addRestriction" && rule.propertyIri === selection));
  if (!rules?.length) return null;
  const reasons = new Map(model.projection.ruleDecisions?.map(({ rule, reason }) => [ruleKey(rule), reason]));
  const groups = Map.groupBy(rules, groupFor);
  return <>{[...groups].map(([kind, items]) => (
    <section className="inspector-section rules" key={kind}>
      <h3 title={ruleGroups[kind].technical}>
        {kind === "inverse" && items.length === 1 ? terms.inverse.label : ruleGroups[kind].label}
        <span className="count">{items.length}</span>
      </h3>
      <ul className="rule-list">{items.map(rule => {
        const key = ruleKey(rule);
        const reason = reasons.get(key);
        const target = rule.kind === "addRestriction" && rule.iri === selection ? rule.propertyIri
          : rule.kind === "addInverseOf" && rule.iri === selection ? rule.inverseIri
          : rule.kind === "defineClassExpression" && rule.iri === selection ? rule.memberIris[0]! : rule.iri;
        return <li key={key}>
          <button title={target} onClick={() => choose({ iri: target })}>
            <span>{describeRule(rule)}</span><ArrowUpRight size={14} />
          </button>
          {reason && <p>{reason}</p>}
        </li>;
      })}</ul>
    </section>
  ))}</>;
}

export function InferenceDetails({ model, inferences, selection, choose }: LinkProps & { readonly inferences: Inferences }) {
  const visible = new Set([...model.projection.classes, ...model.projection.individuals ?? [],
    ...model.projection.dataProperties?.map(p => p.iri) ?? [], ...model.projection.objectProperties?.map(p => p.iri) ?? []]);
  const items = conclusions(inferences).filter(item => !selection || item.iris.includes(selection));
  if (!items.length && !inferences.truncated) return null;
  return <section className="inspector-section conclusions">
    <h3 title={terms.inferred.technical}>{terms.inferred.label} <span className="count">{items.length}</span></h3>
    {inferences.truncated && <p role="status">HermiT reached the calculation limit. Only some conclusions are shown.</p>}
    <ul className="rule-list">{items.map(({ iris, label, technical }) => {
      const target = iris.find(iri => iri !== selection && visible.has(iri)) ?? iris.find(iri => visible.has(iri));
      const title = [technical, ...iris].join("\n");
      return <li key={JSON.stringify([iris, label])}>{target
        ? <button title={title} onClick={() => choose({ iri: target })}><span>{label}</span><ArrowUpRight size={14} /></button>
        : <p title={title}>{label}</p>}</li>;
    })}</ul>
  </section>;
}

function relation({ kind, left, right }: Parameters<typeof describeRelation>[0]) {
  const label = describeRelation({ kind, left: iriLabel({ iri: left }), right: iriLabel({ iri: right }) });
  return { iris: [left, right], label, technical: terms[kind].technical };
}

export function conclusions(report: Inferences) {
  return [
    ...report.subclassEdges.map(({ child, parent }) => relation({ kind: "subclass", left: child, right: parent })),
    ...report.equivalentPairs.map(([left, right]) => relation({ kind: "equivalent", left, right })),
    ...report.disjointPairs.map(([left, right]) => relation({ kind: "disjoint", left, right })),
    ...report.individualTypes.map(({ individual, classIri }) => relation({ kind: "instance", left: individual, right: classIri })),
    ...(report.sameIndividuals ?? []).map(([a, b]) => ({
      technical: "owl:sameAs", iris: [a, b], label: iriLabel({ iri: a }) + " is the same as " + iriLabel({ iri: b }),
    })),
    ...(report.dataAssertions ?? []).map(({ subject, propertyIri, value, datatypeIri }) => ({
      technical: "Data property assertion", iris: [subject, propertyIri], label: iriLabel({ iri: subject }) + " → " + iriLabel({ iri: propertyIri }) +
        " → " + JSON.stringify(value) + " (" + iriLabel({ iri: datatypeIri }) + ")",
    })),
    ...report.objectAssertions.map(({ subject, propertyIri, object }) => ({
      technical: "Object property assertion", iris: [subject, propertyIri, object], label: [subject, propertyIri, object].map(iri => iriLabel({ iri })).join(" → "),
    })),
  ];
}

function describeExpression(expression: Expression): string {
  switch (expression.kind) {
    case "class": return iriLabel(expression);
    case "oneOf": return "one of " + expression.individualIris.map(iri => iriLabel({ iri })).join(", ");
    case "complementOf": return "not " + describeExpression(expression.operand);
    case "restriction": return describeRule({ ...expression, kind: "addRestriction", iri: "" });
    default: return "(" + expression.members.map(describeExpression).join(expression.kind === "unionOf" ? " or " : " and ") + ")";
  }
}

function describeRule(rule: Rule): string {
  const name = iriLabel(rule);
  if ("propertyIris" in rule) {
    const labels = rule.propertyIris.map(iri => iriLabel({ iri }));
    return rule.kind === "addKey" ? name + " has key " + labels.join(" + ") : labels.join(" → ") + " implies " + name;
  }
  if (rule.kind === "addPropertyCharacteristic") return name + " is " +
    rule.characteristic.replace(/Property$/, "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  if (rule.kind === "addPropertyRelation") {
    const other = iriLabel({ iri: rule.otherIri });
    if (rule.relation === "subPropertyOf") return name + " implies " + other;
    return describeRelation({ kind: rule.relation === "equivalentProperty" ? "equivalent" : "disjoint", left: name, right: other });
  }
  if (rule.kind === "addClassExpression") {
    const expression = describeExpression(rule.expression);
    return rule.equivalent ? describeRelation({ kind: "equivalent", left: name, right: expression }) : name + " must match " + expression;
  }
  if (rule.kind === "addInverseOf") {
    return name + " and " + iriLabel({ iri: rule.inverseIri }) + " describe the same relationship in opposite directions.";
  }
  if (rule.kind === "defineClassExpression") {
    const members = rule.memberIris.map(iri => iriLabel({ iri })).join(rule.operator === "unionOf" ? " or " : " and ");
    return describeRelation({ kind: "equivalent", left: name, right: members });
  }
  const r = rule.restriction;
  const prefix = (rule.iri ? name + (rule.equivalent ? " " + terms.equivalent.label.toLowerCase() + " " : " · ") : "")
    + iriLabel({ iri: rule.propertyIri }) + " ";
  if (r.kind === "hasSelf") return prefix + "itself";
  if (r.kind === "hasValue") {
    return prefix + "= " + (r.value.kind === "iri" ? iriLabel({ iri: r.value.value }) :
      JSON.stringify(r.value.value) + " (xsd:" + iriLabel({ iri: r.value.datatypeIri }) + ")");
  }
  if ("count" in r) {
    const quantifier = { min: "at least", max: "at most", exact: "exactly" }[r.kind];
    return prefix + quantifier + " " + r.count + (r.targetIri ? " " + iriLabel({ iri: r.targetIri }) : "");
  }
  return prefix + (r.kind === "someValuesFrom" ? "some " : "only ") + iriLabel({ iri: r.targetIri });
}
