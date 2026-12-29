import { ArrowDown, ArrowRight, ArrowUpRight, Boxes, ChevronRight, Radio, Route, Zap } from "lucide-react";
import type { AggregateOwner, Command, Decision, DomainEvent } from "../../../../domain/design/behavior.js";
import type { EventFlow } from "./behavior";
import { aggregateScope } from "./map";
import { useNavigation } from "./navigation";
import "./events.css";

function OwnerLink({ owner }: { readonly owner: AggregateOwner }) {
  const { map, open } = useNavigation();
  const aggregate = map.aggregate(owner);
  if (!aggregate) return null;
  return <button type="button" className="owner-link" title={owner.rootIri}
    onClick={() => open({ scope: aggregateScope(aggregate) })}>
    <Boxes size={15} />{owner.context} / {aggregate.name}<ArrowUpRight size={14} />
  </button>;
}

function EventLink({ event, label }: { readonly event: DomainEvent; readonly label?: string }) {
  const { open, scope } = useNavigation();
  const active = scope.kind === "event" && scope.eventIri === event.iri;
  return <button type="button" className="event-link" title={event.iri} aria-current={active ? "page" : undefined}
    onClick={() => open({ scope: { kind: "event", eventIri: event.iri } })}>
    <Radio size={16} /><span>{event.name}{label && <small>{label}</small>}</span><ChevronRight size={15} />
  </button>;
}

function CommandDetails({ command }: { readonly command: Decision<Command> }) {
  const { open } = useNavigation();
  return <details className="command-details">
    <summary title={command.iri}><Zap size={15} />{command.name}<ChevronRight size={14} /></summary>
    <p>{command.reason}</p>
    <button type="button" className="trace-from-command"
      onClick={() => open({ scope: { kind: "trace", commandIri: command.iri } })}><Route size={14} />Trace scenario</button>
  </details>;
}

export function BehaviorIndex() {
  const { map, scope } = useNavigation();
  const { commands, published, incoming } = map.behavior.inScope(scope);
  const focused = scope.kind === "event";
  const local = scope.kind === "aggregate" || scope.kind === "context";
  const flow = scope.kind === "event" ? published.find(f => f.event.iri === scope.eventIri) : undefined;
  if (!commands.length && !published.length && !incoming.length) return null;
  return <>
    {flow && <section className="inspector-section event-details">
      <h3><Radio size={16} />Domain event</h3>
      <strong>{flow.event.name}</strong>
      <code className="iri-value">{flow.event.iri}</code>
      <p>{flow.event.reason}</p>
      <OwnerLink owner={flow.event} />
    </section>}
    {local && commands.length > 0 && <section className="inspector-section behavior-index">
      <h3>Commands<span className="count">{commands.length}</span></h3>
      {commands.map(command => <CommandDetails key={command.iri} command={command} />)}
    </section>}
    {published.length > 0 && <section className="inspector-section behavior-index">
      <h3>{local ? "Published events" : "Domain events"}<span className="count">{published.length}</span></h3>
      {published.map(({ event, publishers, subscribers }) => <EventLink key={event.iri} event={event}
        label={(local && publishers.length ? publishers.map(command => command.name).join(", ") : event.context)
          + " · " + subscribers.length + (subscribers.length === 1 ? " reaction" : " reactions")} />)}
    </section>}
    {local && incoming.length > 0 && <section className="inspector-section behavior-index">
      <h3>Listens for<span className="count">{incoming.length}</span></h3>
      {incoming.map(({ event, command, reaction }) => <EventLink key={reaction.iri} event={event}
        label={event.context + " → " + command.name} />)}
    </section>}
    {focused && <section className="inspector-section">
      <h3>Reading this view</h3>
      <p className="muted">Each reaction listens for one event and requests a command. A command can emit another event.
        These links describe intended behavior. They cannot guarantee delivery, timing or success.</p>
    </section>}
  </>;
}

export function EventCanvas({ flow }: { readonly flow: EventFlow }) {
  const { map } = useNavigation();
  const { event, publishers, subscribers } = flow;
  return <div className="event-canvas" aria-label="Event flow">
    <div className="event-flow">
      <section className="event-publisher">
        <div className="flow-caption">Publisher</div>
        <OwnerLink owner={event} />
        {publishers.map(command => <CommandDetails key={command.iri} command={command} />)}
        {!publishers.length && <p className="muted">No emitting command recorded.</p>}
      </section>
      <div className="flow-connector"><ArrowDown size={18} />Publishes</div>
      <div className="event-signal" title={event.iri}><Radio size={22} />{event.name}</div>
      <div className="flow-connector"><ArrowDown size={18} />
        {subscribers.length} {subscribers.length === 1 ? "reaction" : "reactions"}</div>
      {!subscribers.length && <p className="muted">No subscribers recorded yet.</p>}
      <div className="event-listeners">
        {subscribers.map(({ reaction, command }) =>
          <section key={reaction.iri} className="event-listener">
            <div className="flow-caption">Subscriber</div>
            <OwnerLink owner={command} />
            <h3 title={reaction.iri}>{reaction.name}</h3>
            <p>{reaction.reason}</p>
            <div className="triggered-command">
              <span><ArrowRight size={14} />Triggers</span>
              <CommandDetails command={command} />
            </div>
            {command.emits.map(iri => <EventLink key={iri} event={map.behavior.byEvent.get(iri)!} label="Possible next event" />)}
          </section>)}
      </div>
    </div>
  </div>;
}
