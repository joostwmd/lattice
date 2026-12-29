import { expect, test } from "bun:test";
import { traceScenario } from "../../../src/domain/design/trace-scenario.ts";

const item = iri => ({ iri, name: iri, context: "Ordering", rootIri: "urn:Order", reason: "Checkout" });
const command = (iri, ...emits) => ({ ...item(iri), emits });
const reaction = (eventIri, commandIri) => ({ ...item(eventIri + commandIri), eventIri, commandIri });

test("a shared continuation is expanded once and distinguished from a back edge", () => {
  const behavior = {
    commands: [command("start", "b", "a"), command("shared", "c")],
    events: [item("c"), item("a"), item("b")],
    reactions: [reaction("b", "shared"), reaction("c", "start"), reaction("a", "shared")],
  };
  const steps = traceScenario({ behavior, commandIri: "start" });
  expect(steps.map(s => s.iri)).toEqual(["start", "a", "shared", "c", "start", "b", "shared"]);
  expect(steps[4]).toMatchObject({ parentIndex: 3, depth: 4, outcome: "cycle", repeatOf: 0 });
  expect(steps[6]).toMatchObject({ parentIndex: 5, depth: 2, outcome: "rejoin", repeatOf: 2 });
  expect(steps[6].reaction).toEqual({ iri: "bshared", name: "bshared" });
  expect(traceScenario({ commandIri: "start", behavior: {
    ...behavior, commands: [command("start", "a", "b"), behavior.commands[1]], reactions: behavior.reactions.toReversed(),
  } })).toEqual(steps);
});

test("fan-out preserves every reaction and distinguishes the two kinds of open end", () => {
  const behavior = {
    commands: [command("start", "placed"), command("archive"), command("pay", "paid"), command("unrelated")],
    events: [item("placed"), item("paid")],
    reactions: [reaction("placed", "pay"), reaction("placed", "archive")],
  };
  const steps = traceScenario({ behavior, commandIri: "start" });
  expect(steps.map(s => [s.iri, s.parentIndex, s.outcome])).toEqual([
    ["start", null, "continues"], ["placed", 0, "continues"], ["archive", 1, "no-events"],
    ["pay", 1, "continues"], ["paid", 3, "no-subscribers"],
  ]);
  expect(() => traceScenario({ behavior, commandIri: "placed" })).toThrow(expect.objectContaining({ code: "UNKNOWN_COMMAND" }));
});

test("long chains do not consume the call stack", () => {
  const events = Array.from({ length: 6000 }, (_, i) => item("e" + i));
  const commands = events.map((e, i) => command("c" + i, e.iri));
  const reactions = events.slice(1).map((_, i) => reaction("e" + i, "c" + (i + 1)));
  const steps = traceScenario({ behavior: { commands, events, reactions }, commandIri: "c0" });
  expect(steps.at(-1)).toMatchObject({ depth: 11999, outcome: "no-subscribers" });
});
