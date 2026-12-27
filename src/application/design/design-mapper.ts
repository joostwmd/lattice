import { LatticeError } from "../../domain/errors.js";
import type { Aggregate } from "../../domain/design/aggregate.js";
import type { BoundedContext } from "../../domain/design/bounded-context.js";
import type { DesignChange } from "../../domain/design/domain-design.js";
import type { Assertion, RdfStatement } from "../ports/turtle-parser.js";
import { storedAggregate, storedContext } from "./design-schema.js";

export const aggregateProperty = "urn:lattice:aggregate";
export const contextProperty = "urn:lattice:context";
const project = "urn:lattice:design";

export function readDesign({ statements }: { readonly statements: readonly RdfStatement[] }) {
  const contexts: BoundedContext[] = [];
  const aggregates: Aggregate[] = [];
  for (const statement of statements) {
    if (statement.predicate === contextProperty) contexts.push(contextRecord(statement));
    if (statement.predicate === aggregateProperty) aggregates.push(aggregateRecord(statement));
  }
  return {
    ...(contexts.length ? { contexts } : {}),
    ...(aggregates.length ? { aggregates } : {}),
  };
}

export function designAssertion({ change, reason }: { readonly change: DesignChange; readonly reason: string }): Assertion {
  if ("rootIri" in change) {
    const { context, name, invariants, members, references } = change;
    const value = JSON.stringify({ version: 2, context, name, invariants, members, references, reason });
    return { subject: change.rootIri, predicate: aggregateProperty, object: { kind: "literal", value } };
  }
  const value = JSON.stringify({ version: 1, name: change.name, purpose: change.purpose, reason });
  return { subject: project, predicate: contextProperty, object: { kind: "literal", value } };
}

export function previousDesignRecord({ statements, change }: {
  readonly statements: readonly RdfStatement[];
  readonly change: DesignChange;
}) {
  const match = statements.find(s => "rootIri" in change
    ? s.predicate === aggregateProperty && s.subject.value === change.rootIri && aggregateRecord(s).context === change.context
    : s.predicate === contextProperty && contextRecord(s).name === change.name);
  if (!match) throw new LatticeError({ code: "INVALID_DESIGN" });
  return match;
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
