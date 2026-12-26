import { ArrowUpRight } from "lucide-react";
import { ruleKey, type Rule } from "../../../domain/ontology/rule";
import type { Inferences } from "../../../application/ports/ontology-validator";
import type { Model } from "./model-client";
import { describeRelation, terms } from "./terminology";
import { iriLabel } from "./iri-label";

type LinkProps = {
  readonly model: Model;
  readonly selection: string | null;
  readonly choose: (input: { readonly iri: string }) => void;
};

export function RuleDetails({ model, selection, choose }: LinkProps) {
  const rules = model.projection.rules?.filter(rule => !selection || rule.iri === selection ||
    (rule.kind === "addInverseOf" && rule.inverseIri === selection) ||
    (rule.kind === "addRestriction" && rule.propertyIri === selection));
  if (!rules?.length) return null;
  const reasons = new Map(model.projection.ruleDecisions?.map(({ rule, reason }) => [ruleKey(rule), reason]));
  return <section className="inspector-section rules">
    <h3>Ontology rules <span className="count">{rules.length}</span></h3>
    <ul className="rule-list">{rules.map(rule => {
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
  </section>;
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

function describeRule(rule: Rule) {
  const name = iriLabel(rule);
  if (rule.kind === "addInverseOf") return name + " is the inverse of " + iriLabel({ iri: rule.inverseIri });
  if (rule.kind === "defineClassExpression") {
    return name + " ≡ " + rule.memberIris.map(iri => iriLabel({ iri })).join(rule.operator === "unionOf" ? " or " : " and ");
  }
  const r = rule.restriction;
  const prefix = name + (rule.equivalent ? " ≡ " : " · ") + iriLabel({ iri: rule.propertyIri }) + " ";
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
