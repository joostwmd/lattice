import { useState } from "react";
import { ArrowUpRight, Boxes, ChevronRight, Layers, Search } from "lucide-react";
import type { Aggregate } from "../../../../domain/design/aggregate.js";
import type { Model } from "../model-client";
import { iriLabel } from "../iri-label";
import { aggregateScope, roleIn } from "./map";
import { useNavigation } from "./navigation";
import { BehaviorIndex } from "./event-canvas";

function TypeFinder({ model }: { readonly model: Model }) {
  const { open } = useNavigation();
  const [query, setQuery] = useState("");
  const { classes, aggregates } = model.projection;
  const filter = query.trim().toLowerCase();
  const matches = filter ? classes.filter(iri => iri.toLowerCase().includes(filter)) : [];
  return (
    <section className="inspector-section">
      <h3>Find a type<span className="count">{classes.length}</span></h3>
      <label className="class-filter"><Search size={15} /><input type="search" aria-label="Find a type across contexts"
        placeholder="Search all contexts…" value={query} onChange={event => setQuery(event.target.value)} /></label>
      {filter && !matches.length && <p className="muted">No matching types.</p>}
      <ul className="class-list">
        {matches.map(iri => {
          const owners = aggregates?.filter(aggregate => roleIn({ aggregate, iri }));
          return <li key={iri}>
            {owners?.length ? owners.map(aggregate =>
              <button type="button" key={JSON.stringify(aggregateScope(aggregate))} title={iri}
                onClick={() => open({ scope: aggregateScope(aggregate), iri })}>
                <span>{iriLabel({ iri })}<br />{aggregate.context} / {aggregate.name}</span><ChevronRight size={14} />
              </button>) :
              <button type="button" title={iri} onClick={() => open({ scope: { kind: "ontology" }, iri })}>
                <span>{iriLabel({ iri })} · Unassigned</span><ArrowUpRight size={14} />
              </button>}
          </li>;
        })}
      </ul>
    </section>
  );
}

export function Rules({ aggregate }: { readonly aggregate: Aggregate }) {
  if (!aggregate.invariants.length) return null;
  return <><strong>Business rules</strong>
    <ul>{aggregate.invariants.map(rule => <li key={rule}>{rule}</li>)}</ul>
    <p className="muted">For implementation. Outside the OWL check.</p></>;
}

export function DesignOverview({ model }: { readonly model: Model }) {
  const { map, scope, open } = useNavigation();
  const context = "context" in scope ? map.contexts.find(item => item.name === scope.context) : null;
  const aggregate = scope.kind === "aggregate" ? map.aggregate(scope) : null;
  const links = aggregate ? map.targets(aggregate) : context?.aggregates;
  if (scope.kind === "event") return <BehaviorIndex />;
  return <>
    {aggregate ? <section className="inspector-section domain-design">
      <h3>Why these types belong together</h3><p>{aggregate.reason}</p>
      <Rules aggregate={aggregate} />
    </section> : context ? <section className="inspector-section domain-design">
      <h3>Responsibility</h3><p>{context.definition?.purpose ?? "No purpose recorded."}</p>
      {context.definition && <><strong>Why this boundary exists</strong><p>{context.definition.reason}</p></>}
    </section> : <section className="inspector-section">
      <h3>Bounded contexts<span className="count">{map.contexts.length}</span></h3>
      <ul className="class-list">
        {map.contexts.map(item => <li key={item.name}>
          <button type="button" onClick={() => open({ scope: { kind: "context", context: item.name } })}>
            <Layers size={15} /><span>{item.name}</span><ChevronRight size={15} />
          </button>
        </li>)}
      </ul>
      <p className="muted">Each context defines its own terms. A reference connects it to a boundary it depends on.</p>
    </section>}
    <BehaviorIndex />
    {links && <section className="inspector-section">
      <h3>{aggregate ? "References" : "Aggregates"}<span className="count">{links.length}</span></h3>
      <ul className="class-list">
        {links.map(item => <li key={JSON.stringify(aggregateScope(item))}>
          <button type="button" onClick={() => open({ scope: aggregateScope(item) })}>
            <Boxes size={15} /><span>{aggregate && item.context + " / "}{item.name}</span><ChevronRight size={15} />
          </button>
        </li>)}
      </ul>
      {!links.length && <p className="muted">None recorded yet.</p>}
    </section>}
    <TypeFinder model={model} />
    <section className="inspector-section source-section">
      <h3>Source</h3><code title={model.revision}>ontology.ttl · {model.revision.slice(0, 10)}</code>
      {model.coverageWarnings.map(warning => <p key={warning} className="muted">{warning}</p>)}
    </section>
  </>;
}
