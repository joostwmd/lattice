import { disjointDirectParents } from "../../../domain/ontology/asserted-relationships.js";
import { ArrowUpRight, CircleCheck, LoaderCircle, TriangleAlert } from "lucide-react";
import { describeRelation, terms } from "./terminology";
import { iriLabel } from "./iri-label";
import type { Model } from "./model-client";

interface PanelProps {
  readonly model: Model;
  readonly selection: string | null;
  readonly choose: (input: { readonly iri: string }) => void;
}

const ruleLabels: Readonly<Record<string, string>> = {
  UseOfNonSimplePropertyInCardinalityRestriction: "A quantity rule uses a relationship that OWL cannot count directly.",
  UseOfUndeclaredClass: "A type is missing its definition.",
  UseOfUndeclaredObjectProperty: "A relationship is missing its definition.",
};

export function ValidationPanel({ model, selection, choose }: PanelProps) {
  const check = model.latestValidation;
  if (!check || check.state === "validating") {
    return <div className="check-status" role="status"><LoaderCircle className="refreshing" size={16} />Validating…</div>;
  }
  if (check.state === "completed" && check.report.classSatisfiability === "passed") {
    return <div className="check-status passed"><CircleCheck size={16} />{model.projection.contexts || model.projection.aggregates ? "OWL validation passed" : "Validation passed"}</div>;
  }

  let title: string;
  let technical: string | undefined;
  let details;
  if (check.state === "failed") {
    title = "Validation did not finish";
    details = <p>{check.error.message}</p>;
  } else if (check.report.profile === "failed") {
    title = "Unsupported combination of rules";
    technical = "OWL 2 DL profile violation";
    details = <><ul>{check.report.findings.map(({ rule }) =>
      <li key={rule} title={rule}>{ruleLabels[rule] ?? rule.replace(/([a-z])([A-Z])/g, "$1 $2")}</li>)}</ul>
      <p>The checks for conflicts and impossible types were skipped.</p></>;
  } else if (check.report.consistency === "failed") {
    title = terms.conflict.label;
    technical = terms.conflict.technical;
    details = <><p>The rules and facts cannot all be true at once. The check for impossible types was skipped.</p>
      <Explanation axioms={check.report.findings[0].axioms} /></>;
  } else {
    const classes = check.report.unsatisfiableClasses;
    title = `${classes.length} impossible ${classes.length === 1 ? "type" : "types"}`;
    technical = terms.impossible.technical;
    details = <ul>{check.report.findings.map(({ iri, axioms }) => {
      const label = iriLabel({ iri });
      const visible = model.projection.classes.includes(iri);
      return <li key={iri}>
        {visible && iri !== selection
          ? <button className="finding-link" onClick={() => choose({ iri })} title={iri}>{label}<ArrowUpRight size={15} /></button>
          : <strong title={iri}>{visible ? label : iri}</strong>}
        <p>Nothing can be an example of {label} under the current rules.</p>
        {iri === selection && <DisjointParents model={model} iri={iri} />}
        <Explanation axioms={axioms} />
      </li>;
    })}</ul>;
  }
  return <section className="validation-finding" aria-label="Validation findings">
    <h3 title={technical}><TriangleAlert size={18} aria-hidden="true" />{title}</h3>
    {details}
  </section>;
}

function DisjointParents({ model, iri }: { readonly model: Model; readonly iri: string }) {
  const pairs = disjointDirectParents({ iri, relationships: model.projection });
  return <>{pairs.map(([left, right]) => <p key={JSON.stringify([left, right])}>
    {iriLabel({ iri })} is a type of both <strong>{iriLabel({ iri: left })}</strong> and <strong>{iriLabel({ iri: right })}</strong>.
    {" "}These types cannot overlap.
  </p>)}</>;
}

function Explanation({ axioms }: { readonly axioms: readonly string[] | undefined }) {
  if (!axioms?.length) return null;
  return <details className="explanation">
    <summary title="Conflicting OWL axioms">Why this fails · {axioms.length} {axioms.length === 1 ? "statement" : "statements"}</summary>
    <ol>{axioms.map(axiom => <li key={axiom} title={axiom}>{explain({ axiom })}</li>)}</ol>
  </details>;
}

function explain({ axiom }: { readonly axiom: string }) {
  const pair = /^(\w+)\(<([^>]+)> <([^>]+)>\)$/.exec(axiom);
  if (pair) {
    const left = iriLabel({ iri: pair[2]! });
    const right = iriLabel({ iri: pair[3]! });
    switch (pair[1]) {
      case "SubClassOf": return describeRelation({ kind: "subclass", left, right }) + ".";
      case "EquivalentClasses": return describeRelation({ kind: "equivalent", left, right }) + ".";
      case "DisjointClasses": return describeRelation({ kind: "disjoint", left, right }) + ".";
      case "ClassAssertion": return describeRelation({ kind: "instance", left: right, right: left }) + ".";
      case "DifferentIndividuals": return left + " is different from " + right + ".";
      case "SameIndividual": return left + " is the same as " + right + ".";
    }
  }
  return <code>{axiom}</code>;
}
