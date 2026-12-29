import { useMemo } from "react";
import { ArrowUpRight, Boxes, CornerDownRight, ListTree, Radio, Route, Zap } from "lucide-react";
import { traceScenario, type ScenarioStep } from "../../../../domain/design/trace-scenario.js";
import type { Model } from "../model-client";
import { aggregateScope } from "./map";
import { Breadcrumbs, useNavigation } from "./navigation";
import "./scenario.css";

const endings = {
  "no-events": "No events recorded",
  "no-subscribers": "No subscribers",
  cycle: "Cycle",
  rejoin: "Shared path",
  continues: "",
};

export function ScenarioView({ commandIri, model }: { readonly commandIri: string; readonly model: Model }) {
  const { map, open, step: savedStep, selectStep } = useNavigation();
  const steps = useMemo(() => traceScenario({ commandIri, behavior: model.projection }), [commandIri, model.projection]);
  const selected = savedStep?.revision === model.revision ? savedStep.index : 0;
  const step = steps[selected]!;
  const parent = step.parentIndex === null ? null : steps[step.parentIndex];
  const owner = map.aggregate(step)!;
  const item = step.kind === "event" ? map.behavior.byEvent.get(step.iri) : map.behavior.byCommand.get(step.iri);
  const reaction = model.projection.reactions?.find(r => r.iri === step.reaction?.iri);
  function focus({ index }: { readonly index: number }) {
    selectStep({ index, revision: model.revision });
    document.getElementById("trace-step-" + index)?.focus();
  }
  return <>
    <section className="graph-workspace" aria-labelledby="graph-heading">
      <header className="workspace-heading">
        <Breadcrumbs />
        <div className="graph-title">
          <h1 id="graph-heading">Scenario trace</h1>
          <label className="trace-start">Start from
            <select value={commandIri} onChange={event => open({ scope: { kind: "trace", commandIri: event.target.value } })}>
              {model.projection.commands?.map(command =>
                <option key={command.iri} value={command.iri}>{command.context} / {command.name}</option>)}
            </select>
          </label>
        </div>
      </header>
      <div className="scenario-canvas">
        <ol aria-label="Possible paths">
          {steps.map((entry, index) => <li key={index} style={{ paddingInlineStart: Math.min(entry.depth, 8) * 3 + "%" }}>
            {entry.depth > 0 && <CornerDownRight className="trace-branch" size={17} aria-hidden="true" />}
            <button type="button" className={"trace-row " + entry.kind} aria-pressed={index === selected}
              title={entry.iri} id={"trace-step-" + index} onClick={() => selectStep({ index, revision: model.revision })}>
              <span className="trace-icon">{entry.kind === "command" ? <Zap size={17} /> : <Radio size={17} />}</span>
              <span className="trace-label">
                <small>{entry.kind === "command" ? "Command" : "Event"}{entry.reaction && " · " + entry.reaction.name}</small>
                <strong>{entry.name}</strong>
              </span>
              <span className="trace-owner">{entry.context} / {map.aggregate(entry)?.name}
                {entry.outcome !== "continues" && <small className={entry.outcome}>{endings[entry.outcome]}</small>}
              </span>
            </button>
          </li>)}
        </ol>
      </div>
      <div className="legend"><span><Route size={15} />Branches show possible outcomes. Their order does not imply timing.</span></div>
    </section>
    <aside className="inspector" aria-label="Scenario inspector">
      <header className="inspector-header"><ListTree size={18} /><h2>Step inspector</h2></header>
      <div key={selected} className="inspector-body">
        <section className="inspector-section event-details trace-details">
          <h3>{step.kind === "command" ? "Command" : "Domain event"}</h3>
          <strong>{step.name}</strong>
          <code className="iri-value">{step.iri}</code>
          <p>{item?.reason}</p>
          <button type="button" className="owner-link" onClick={() => open({ scope: aggregateScope(owner) })}>
            <Boxes size={15} />{step.context} / {owner.name}<ArrowUpRight size={14} />
          </button>
          {step.kind === "event" && <button className="owner-link" onClick={() => open({ scope: { kind: "event", eventIri: step.iri } })}>
            <Radio size={15} />Explore event<ArrowUpRight size={14} /></button>}
        </section>
        {parent && <section className="inspector-section event-details">
          <h3>{step.kind === "command" ? "Listens for" : "Emitted by"}</h3>
          <button className="owner-link" onClick={() => focus({ index: step.parentIndex! })}>{parent.name}<ArrowUpRight size={14} /></button>
          {reaction && <><strong>{reaction.name}</strong><p>{reaction.reason}</p></>}
        </section>}
        <section className="inspector-section trace-notes">
          <h3>{endings[step.outcome] || "Possible next steps"}</h3>
          {step.repeatOf !== undefined
            ? <><p className="muted">{step.outcome === "cycle" ? "This path leads back to an earlier step." : "Another branch already explores this step."}</p>
              <button className="owner-link" onClick={() => focus({ index: step.repeatOf! })}>Go to first occurrence <ArrowUpRight size={14} /></button></>
            : <NextSteps steps={steps} selected={selected} focus={focus} />}
        </section>
        <section className="inspector-section"><h3>Model revision</h3><code title={model.revision}>{model.revision.slice(0, 10)}</code></section>
      </div>
    </aside>
  </>;
}

function NextSteps({ steps, selected, focus }: {
  readonly steps: readonly ScenarioStep[];
  readonly selected: number;
  readonly focus: (input: { readonly index: number }) => void;
}) {
  if (steps[selected]?.outcome !== "continues") return <p className="muted">The recorded path ends here.</p>;
  return <ul className="class-list">{steps.map((step, index) => step.parentIndex === selected &&
    <li key={index}><button onClick={() => focus({ index })}><span>{step.name}</span><ArrowUpRight size={14} /></button></li>)}</ul>;
}
