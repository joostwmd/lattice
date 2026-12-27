import { ArrowUpRight, ChevronRight, Layers } from "lucide-react";
import { iriLabel } from "../iri-label";
import { aggregateScope, roleIn } from "./map";
import { useNavigation } from "./navigation";
import { Rules } from "./overview";

export function Ownership({ selection, choose }: {
  readonly selection: string | null;
  readonly choose: (input: { readonly iri: string }) => void;
}) {
  const { map, open } = useNavigation();
  if (!map.contexts.length) return null;
  const contexts = map.contexts.map(context => ({
    ...context, aggregates: context.aggregates.filter(aggregate => !selection || roleIn({ aggregate, iri: selection })),
  })).filter(context => !selection || context.aggregates.length);
  return (
    <section className="inspector-section domain-design">
      <h3><Layers size={16} />Bounded contexts</h3>
      {!contexts.length && <p>Unassigned</p>}
      {contexts.map(({ name, aggregates }) => (
        <details key={name} open>
          <summary><ChevronRight size={14} />{name}</summary>
          {aggregates.map(aggregate => (
            <section key={aggregate.rootIri}>
              <h4><button type="button" onClick={() => open({ scope: aggregateScope(aggregate) })}>
                {aggregate.name}<ArrowUpRight size={14} /></button>
                <span>{selection ? roleIn({ aggregate, iri: selection }) : "Aggregate"}</span></h4>
              {!selection && <button type="button" onClick={() => choose({ iri: aggregate.rootIri })} title={aggregate.rootIri}>
                Root · {iriLabel({ iri: aggregate.rootIri })}<ArrowUpRight size={14} />
              </button>}
              <p>{aggregate.reason}</p>
              <Rules aggregate={aggregate} />
            </section>
          ))}
        </details>
      ))}
    </section>
  );
}
