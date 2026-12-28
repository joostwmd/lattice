import { LatticeError } from "../errors.js";
import type { AggregateDefinition } from "./aggregate.js";

interface Definition {
  readonly iri: string;
  readonly name: string;
}

export interface AggregateOwner {
  readonly context: string;
  readonly rootIri: string;
}

export interface Command extends Definition, AggregateOwner {
  readonly emits: readonly string[];
}

export interface DomainEvent extends Definition, AggregateOwner {}

export interface Reaction extends Definition {
  readonly eventIri: string;
  readonly commandIri: string;
}

export type Decision<T> = T & { readonly reason: string };

export interface Behavior {
  readonly commands?: readonly Decision<Command>[] | undefined;
  readonly events?: readonly Decision<DomainEvent>[] | undefined;
  readonly reactions?: readonly Decision<Reaction>[] | undefined;
}

export type BehaviorChange =
  | ({ readonly kind: "defineCommand" | "updateCommand" } & Command)
  | ({ readonly kind: "defineDomainEvent" | "updateDomainEvent" } & DomainEvent)
  | ({ readonly kind: "defineReaction" | "updateReaction" } & Reaction)
  | { readonly kind: "removeBehavior"; readonly iri: string };

export function aggregateKey({ context, rootIri }: AggregateOwner) {
  return JSON.stringify([context, rootIri]);
}

/** Subscriptions belong to the handler of the target command. No second owner to synchronize. */
export function checkBehavior({ behavior, aggregates }: {
  readonly behavior: Behavior;
  readonly aggregates: readonly AggregateDefinition[];
}) {
  const { commands = [], events = [], reactions = [] } = behavior;
  const owners = new Set(aggregates.map(aggregateKey));
  const identities = new Set<string>();
  const names = new Set<string>();
  const eventsByIri = new Map(events.map(event => [event.iri, event]));
  const commandsByIri = new Map(commands.map(command => [command.iri, command]));
  const subscriptions = new Set<string>();

  function register({ item, owner, kind }: {
    readonly item: Definition; readonly owner: AggregateOwner; readonly kind: string;
  }) {
    if (!owners.has(aggregateKey(owner))) throw new LatticeError({ code: "UNKNOWN_AGGREGATE" });
    const key = JSON.stringify([owner.context, kind, item.name]);
    if (identities.has(item.iri) || names.has(key)) throw new LatticeError({ code: "DUPLICATE_BEHAVIOR" });
    identities.add(item.iri);
    names.add(key);
  }

  for (const item of events) register({ item, owner: item, kind: "event" });
  for (const item of commands) {
    register({ item, owner: item, kind: "command" });
    if (new Set(item.emits).size !== item.emits.length) throw new LatticeError({ code: "DUPLICATE_BEHAVIOR" });
    for (const iri of item.emits) {
      const event = eventsByIri.get(iri);
      if (!event) throw new LatticeError({ code: "UNKNOWN_DOMAIN_EVENT" });
      if (aggregateKey(event) !== aggregateKey(item)) throw new LatticeError({ code: "EVENT_OWNER_MISMATCH" });
    }
  }
  for (const item of reactions) {
    if (!eventsByIri.has(item.eventIri)) throw new LatticeError({ code: "UNKNOWN_DOMAIN_EVENT" });
    const command = commandsByIri.get(item.commandIri);
    if (!command) throw new LatticeError({ code: "UNKNOWN_COMMAND" });
    register({ item, owner: command, kind: "reaction" });
    const key = JSON.stringify([item.eventIri, item.commandIri]);
    if (subscriptions.has(key)) throw new LatticeError({ code: "DUPLICATE_REACTION" });
    subscriptions.add(key);
  }
}

export function changeBehavior({ behavior, change, reason, aggregates }: {
  readonly behavior: Behavior; readonly change: BehaviorChange; readonly reason: string;
  readonly aggregates: readonly AggregateDefinition[];
}): Behavior {
  const { commands = [], events = [], reactions = [] } = behavior;
  const { iri } = change;
  const present = [...events, ...commands, ...reactions].some(item => item.iri === iri);
  if (change.kind.startsWith("define") && present) throw new LatticeError({ code: "DUPLICATE_BEHAVIOR" });
  const next = {
    commands: commands.filter(item => item.iri !== iri),
    events: events.filter(item => item.iri !== iri),
    reactions: reactions.filter(item => item.iri !== iri),
  };
  function requireTarget({ count, remaining }: { readonly count: number; readonly remaining: number }) {
    if (change.kind.startsWith("update") && count === remaining) throw new LatticeError({ code: "UNKNOWN_BEHAVIOR" });
  }
  switch (change.kind) {
    case "defineCommand":
    case "updateCommand":
      requireTarget({ count: commands.length, remaining: next.commands.length });
      next.commands.push({ ...change, reason });
      break;
    case "defineDomainEvent":
    case "updateDomainEvent":
      requireTarget({ count: events.length, remaining: next.events.length });
      next.events.push({ ...change, reason });
      break;
    case "defineReaction":
    case "updateReaction":
      requireTarget({ count: reactions.length, remaining: next.reactions.length });
      next.reactions.push({ ...change, reason });
      break;
    case "removeBehavior":
      if (!present) throw new LatticeError({ code: "UNKNOWN_BEHAVIOR" });
      if (commands.some(c => c.emits.includes(iri)) || reactions.some(r => r.commandIri === iri || r.eventIri === iri)) {
        throw new LatticeError({ code: "ENTITY_REFERENCED" });
      }
  }
  checkBehavior({ aggregates, behavior: next });
  return next;
}
