import { disjointDirectParents } from "../../../domain/ontology/asserted-relationships.js";
import { ArrowUpRight, CircleCheck, LoaderCircle, TriangleAlert } from "lucide-react";
import { iriLabel } from "./iri-label";
import type { Model } from "./model-client";

interface PanelProps {
  readonly model: Model;
  readonly selection: string | null;
  readonly choose: (input: { readonly iri: string }) => void;
}

const ruleLabels: Readonly<Record<string, string>> = {
  UseOfNonSimplePropertyInCardinalityRestriction: "A cardinality restriction uses a non-simple property.",
  UseOfUndeclaredClass: "A class is used without a declaration.",
  UseOfUndeclaredObjectProperty: "An object property is used without a declaration.",
};

export function ValidationPanel({ model, selection, choose }: PanelProps) {
  const check = model.latestValidation;
  if (!check || check.state === "validating") {
    return <div className="check-status" role="status"><LoaderCircle className="refreshing" size={16} />Validating…</div>;
  }
  if (check.state === "completed" && check.report.classSatisfiability === "passed") {
    return <div className="check-status passed"><CircleCheck size={16} />Validation passed</div>;
  }

  let title: string;
  let details;
  if (check.state === "failed") {
    title = "Validation did not finish";
    details = <p>{check.error.message}</p>;
  } else if (check.report.profile === "failed") {
    title = "OWL 2 DL profile violation";
    details = <><ul>{check.report.findings.map(({ rule }) =>
      <li key={rule}>{ruleLabels[rule] && <p>{ruleLabels[rule]}</p>}<code>{rule}</code></li>)}</ul>
      <p>Consistency and class checks were skipped.</p></>;
  } else if (check.report.consistency === "failed") {
    title = "Inconsistent ontology";
    details = <p>These assertions cannot all hold together. Class checking was skipped.</p>;
  } else {
    const classes = check.report.unsatisfiableClasses;
    title = `${classes.length} impossible ${classes.length === 1 ? "class" : "classes"}`;
    details = <ul>{classes.map(iri => {
      const label = iriLabel({ iri });
      const visible = model.projection.classes.includes(iri);
      return <li key={iri}>
        {visible && iri !== selection
          ? <button className="finding-link" onClick={() => choose({ iri })} title={iri}>{label}<ArrowUpRight size={15} /></button>
          : <strong title={iri}>{visible ? label : iri}</strong>}
        <p>No individual can be an instance of {label} under the current model.</p>
        {iri === selection && <DisjointParents model={model} iri={iri} />}
      </li>;
    })}</ul>;
  }
  return <section className="validation-finding" aria-label="Validation findings">
    <h3><TriangleAlert size={18} aria-hidden="true" />{title}</h3>
    {details}
  </section>;
}

function DisjointParents({ model, iri }: { readonly model: Model; readonly iri: string }) {
  const pairs = disjointDirectParents({ iri, relationships: model.projection });
  return <>{pairs.map(([left, right]) => <p key={JSON.stringify([left, right])}>
    {iriLabel({ iri })} is a subclass of <strong>{iriLabel({ iri: left })}</strong> and <strong>{iriLabel({ iri: right })}</strong>.
    {" "}Those classes are declared disjoint.
  </p>)}</>;
}
