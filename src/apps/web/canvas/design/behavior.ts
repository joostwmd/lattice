import type { AggregateOwner, Behavior } from "../../../../domain/design/behavior.js";
import type { Scope } from "./map";

export function behaviorMap({ commands = [], events = [], reactions = [] }: Behavior) {
  const byCommand = new Map(commands.map(item => [item.iri, item]));
  const byEvent = new Map(events.map(item => [item.iri, item]));
  const outputs = Map.groupBy(commands.flatMap(command => command.emits.map(iri => ({ iri, command }))), item => item.iri);
  const subscriptions = Map.groupBy(reactions, item => item.eventIri);
  // Resolve just the selected event. A reaction can lead back to an earlier event.
  const flows = events.map(event => ({
    event,
    publishers: (outputs.get(event.iri) ?? []).map(item => item.command),
    subscribers: (subscriptions.get(event.iri) ?? []).flatMap(reaction => {
      const command = byCommand.get(reaction.commandIri);
      return command ? [{ reaction, command }] : [];
    }),
  }));
  function inScope(scope: Scope) {
    function includes(owner: AggregateOwner) {
      if (scope.kind === "context") return scope.context === owner.context;
      if (scope.kind === "aggregate") return scope.context === owner.context && scope.rootIri === owner.rootIri;
      return true;
    }
    return {
      commands: commands.filter(includes),
      published: flows.filter(flow => includes(flow.event)),
      incoming: flows.flatMap(({ event, subscribers }) => subscribers.filter(s => includes(s.command)).map(s => ({ ...s, event }))),
    };
  }
  return { flows, byCommand, byEvent, inScope };
}

export type EventFlow = ReturnType<typeof behaviorMap>["flows"][number];
