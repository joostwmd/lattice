import { LatticeError } from "../../domain/errors.js";
import type { Aggregate } from "../../domain/design/aggregate.js";
import type { BoundedContext } from "../../domain/design/bounded-context.js";
import type { RdfStatement } from "../ports/turtle-parser.js";
import { storedAggregate, storedContext } from "./design-schema.js";
import { nativeDesign } from "./native-design.js";

export const aggregateProperty = "urn:lattice:aggregate";
export const contextProperty = "urn:lattice:context";
const project = "urn:lattice:design";

export function legacyRecords({ statements }: { readonly statements: readonly RdfStatement[] }) {
  const contexts = statements.filter(s => s.predicate === contextProperty)
    .map(statement => ({ statement, definition: contextRecord(statement) }));
  const aggregates = statements.filter(s => s.predicate === aggregateProperty)
    .map(statement => ({ statement, definition: aggregateRecord(statement) }));
  return { contexts, aggregates };
}

export function readDesign({ statements }: { readonly statements: readonly RdfStatement[] }) {
  const native = nativeDesign({ statements });
  const legacy = legacyRecords({ statements });
  const contexts = [...native.contexts, ...legacy.contexts.map(record => record.definition)];
  const aggregates = [...native.aggregates, ...legacy.aggregates.map(record => record.definition)];
  const { commands, events, reactions } = native;
  return {
    consumed: native.consumed,
    projection: {
      ...(contexts.length ? { contexts } : {}),
      ...(aggregates.length ? { aggregates } : {}),
      ...(commands.length ? { commands } : {}),
      ...(events.length ? { events } : {}),
      ...(reactions.length ? { reactions } : {}),
    },
  };
}

function record({ subject, object }: RdfStatement): unknown {
  if (subject.kind !== "iri" || object.kind !== "literal" || object.datatype !== "http://www.w3.org/2001/XMLSchema#string") {
    throw new LatticeError({ code: "INVALID_DESIGN" });
  }
  try {
    return JSON.parse(object.value);
  } catch (cause) {
    throw new LatticeError({ code: "INVALID_DESIGN", cause });
  }
}

function contextRecord(statement: RdfStatement): BoundedContext {
  const parsed = storedContext.safeParse(record(statement));
  if (statement.subject.value !== project || !parsed.success) throw new LatticeError({ code: "INVALID_DESIGN" });
  const { version, ...context } = parsed.data;
  return context;
}

function aggregateRecord(statement: RdfStatement): Aggregate {
  const parsed = storedAggregate.safeParse(record(statement));
  if (!parsed.success) throw new LatticeError({ code: "INVALID_DESIGN" });
  if (!("version" in parsed.data)) return { rootIri: statement.subject.value, ...parsed.data };
  const { version, ...definition } = parsed.data;
  return { rootIri: statement.subject.value, ...definition };
}
