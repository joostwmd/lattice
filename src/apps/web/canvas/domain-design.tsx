import { ArrowUpRight, ChevronRight, Layers } from "lucide-react";
import { iriLabel } from "./iri-label";
import type { Model } from "./model-client";

export function DomainDesign({ model, selection, choose }: {
  readonly model: Model;
  readonly selection: string | null;
  readonly choose: (input: { readonly iri: string }) => void;
}) {
  const aggregates = model.projection.aggregates?.filter(item => selection === null || item.rootIri === selection);
  if (!aggregates?.length) return null;
  const contexts = Map.groupBy(aggregates, item => item.context);
  return (
    <section className="inspector-section domain-design">
      <h3><Layers size={16} />Bounded contexts</h3>
      {[...contexts].map(([context, items]) => (
        <details key={context} open>
          <summary><ChevronRight size={14} />{context}</summary>
          {items.map(({ name, rootIri, invariants, reason }) => (
            <section key={name}>
              <h4>{name} <span>Aggregate</span></h4>
              {selection === null && (
                <button type="button" onClick={() => choose({ iri: rootIri })} title={rootIri}>
                  Root · {iriLabel({ iri: rootIri })}<ArrowUpRight size={14} />
                </button>
              )}
              <p>{reason}</p>
              <strong>Invariants</strong>
              <ul>{invariants.map(rule => <li key={rule}>{rule}</li>)}</ul>
            </section>
          ))}
        </details>
      ))}
    </section>
  );
}
