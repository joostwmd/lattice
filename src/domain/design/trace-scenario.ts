import { LatticeError } from "../errors.js";
import type { AggregateOwner, Behavior, Command, Reaction } from "./behavior.js";

type Subscription = Pick<Reaction, "iri" | "name">;

export interface ScenarioStep extends AggregateOwner {
  readonly iri: string;
  readonly name: string;
  readonly kind: "command" | "event";
  readonly parentIndex: number | null;
  readonly depth: number;
  readonly reaction?: Subscription;
  readonly outcome: "continues" | "no-events" | "no-subscribers" | "cycle" | "rejoin";
  readonly repeatOf?: number;
}

interface Link {
  readonly iri: string;
  readonly reaction?: Subscription;
}

interface Visit extends Link {
  readonly parentIndex: number | null;
  readonly depth: number;
}

export function traceScenario({ behavior, commandIri }: {
  readonly behavior: Behavior; readonly commandIri: string;
}): readonly ScenarioStep[] {
  const commands = new Map(behavior.commands?.map(item => [item.iri, item]));
  const events = new Map(behavior.events?.map(item => [item.iri, item]));
  if (!commands.has(commandIri)) throw new LatticeError({ code: "UNKNOWN_COMMAND" });
  const listeners = Map.groupBy(behavior.reactions ?? [], item => item.eventIri);

  function successors({ command, iri }: { readonly command: Command | undefined; readonly iri: string }): Link[] {
    if (command) return command.emits.map(target => ({ iri: target }));
    return (listeners.get(iri) ?? []).map(({ iri, name, commandIri }) => ({ iri: commandIri, reaction: { iri, name } }));
  }

  // A return to the active path is a cycle. A completed branch can be shared
  // by other paths without expanding its entire subtree again.
  const steps: ScenarioStep[] = [];
  const first = new Map<string, number>();
  const active = new Set<string>();
  const pending: (Visit | { readonly leave: string })[] = [{ iri: commandIri, parentIndex: null, depth: 0 }];
  while (pending.length) {
    const visit = pending.pop()!;
    if ("leave" in visit) {
      active.delete(visit.leave);
      continue;
    }
    const { iri, depth } = visit;
    const command = commands.get(iri);
    const item = command ?? events.get(iri);
    if (!item) throw new LatticeError({ code: "INVALID_DESIGN" });
    const kind = command ? "command" : "event";
    const step = { ...visit, name: item.name, context: item.context, rootIri: item.rootIri };
    const repeatOf = first.get(iri);
    if (repeatOf !== undefined) {
      steps.push({ ...step, kind, repeatOf, outcome: active.has(iri) ? "cycle" : "rejoin" });
      continue;
    }
    const index = steps.length;
    const links = successors({ command, iri });
    steps.push({ ...step, kind, outcome: links.length ? "continues" : command ? "no-events" : "no-subscribers" });
    first.set(iri, index);
    active.add(iri);
    pending.push({ leave: iri });
    // Stack order yields ascending IRIs, independent of Turtle statement order.
    links.sort((a, b) => a.iri < b.iri ? 1 : a.iri > b.iri ? -1 : 0);
    for (const link of links) pending.push({ ...link, parentIndex: index, depth: depth + 1 });
  }
  return steps;
}
