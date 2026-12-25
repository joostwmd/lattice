import { ArrowUpRight } from "lucide-react";
import { ruleKey, type Rule } from "../../../domain/ontology/rule";
import type { Inferences } from "../../../application/ports/ontology-validator";
import type { Model } from "./model-client";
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
  const visible = new Set([...model.projection.classes, ...model.projection.objectProperties?.map(p => p.iri) ?? []]);
  const items = conclusions(inferences).filter(item => !selection || item.iris.includes(selection));
  if (!items.length && !inferences.truncated) return null;
  return <section className="inspector-section conclusions">
    <h3>Inferred by HermiT <span className="count">{items.length}</span></h3>
    {inferences.truncated && <p role="status">The inference limit was reached. Only part of the result is shown.</p>}
    <ul className="rule-list">{items.map(({ iris, label }) => {
      const target = iris.find(iri => iri !== selection && visible.has(iri)) ?? iris.find(iri => visible.has(iri));
      const title = iris.join("\n");
      return <li key={JSON.stringify([iris, label])}>{target
        ? <button title={title} onClick={() => choose({ iri: target })}><span>{label}</span><ArrowUpRight size={14} /></button>
        : <p title={title}>{label}</p>}</li>;
    })}</ul>
  </section>;
}

export function conclusions(report: Inferences) {
  return [
    ...report.subclassEdges.map(({ child, parent }) => ({
      iris: [child, parent], label: iriLabel({ iri: child }) + " is a subclass of " + iriLabel({ iri: parent }),
    })),
    ...report.equivalentPairs.map(([a, b]) => ({
      iris: [a, b], label: iriLabel({ iri: a }) + " is equivalent to " + iriLabel({ iri: b }),
    })),
    ...report.disjointPairs.map(([a, b]) => ({
      iris: [a, b], label: iriLabel({ iri: a }) + " is disjoint with " + iriLabel({ iri: b }),
    })),
    ...report.individualTypes.map(({ individual, classIri }) => ({
      iris: [individual, classIri], label: iriLabel({ iri: individual }) + " is an instance of " + iriLabel({ iri: classIri }),
    })),
    ...report.objectAssertions.map(({ subject, propertyIri, object }) => ({
      iris: [subject, propertyIri, object], label: [subject, propertyIri, object].map(iri => iriLabel({ iri })).join(" → "),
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
