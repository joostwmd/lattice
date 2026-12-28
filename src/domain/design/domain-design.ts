import { LatticeError } from "../errors.js";
import type { ConceptIri } from "../ontology/concept-iri.js";
import { checkAggregate, type AggregateDefinition } from "./aggregate.js";
import { checkContext, type ContextDefinition } from "./bounded-context.js";

export type DesignChange =
  | ({ readonly kind: "defineContext" } & ContextDefinition)
  | ({ readonly kind: "updateContext" } & ContextDefinition)
  | ({ readonly kind: "defineAggregate" } & AggregateDefinition)
  | ({ readonly kind: "updateAggregate" } & AggregateDefinition & {
      readonly members: NonNullable<AggregateDefinition["members"]>;
      readonly references: NonNullable<AggregateDefinition["references"]>;
    });

export class DomainDesign {
  private readonly classes: ReadonlySet<ConceptIri>;
  private readonly contexts = new Map<string, ContextDefinition>();
  private readonly aggregates = new Map<string, Map<ConceptIri, AggregateDefinition>>();

  constructor({ classes, contexts, aggregates }: {
    readonly classes: ReadonlySet<ConceptIri>;
    readonly contexts: readonly ContextDefinition[];
    readonly aggregates: readonly AggregateDefinition[];
  }) {
    this.classes = classes;
    for (const context of contexts) this.setContext({ context, update: false });
    // File order has no meaning. Resolve references only after indexing every root.
    for (const aggregate of aggregates) {
      checkAggregate({ definition: aggregate, classes });
      const roots = this.aggregates.get(aggregate.context) ?? new Map<ConceptIri, AggregateDefinition>();
      if (roots.has(aggregate.rootIri)) throw new LatticeError({ code: "DUPLICATE_AGGREGATE" });
      roots.set(aggregate.rootIri, aggregate);
      this.aggregates.set(aggregate.context, roots);
    }
    for (const roots of this.aggregates.values()) this.checkOwnership({ roots });
    for (const aggregate of aggregates) this.checkReferences(aggregate);
  }

  definitions(): readonly AggregateDefinition[] {
    return [...this.aggregates.values()].flatMap(group => [...group.values()]);
  }

  apply(change: DesignChange) {
    if (!("rootIri" in change)) return this.setContext({ context: change, update: change.kind === "updateContext" });
    checkAggregate({ definition: change, classes: this.classes });
    const roots = new Map(this.aggregates.get(change.context));
    const exists = roots.has(change.rootIri);
    if (change.kind === "updateAggregate" && !exists) throw new LatticeError({ code: "UNKNOWN_AGGREGATE" });
    if (change.kind === "defineAggregate" && exists) throw new LatticeError({ code: "DUPLICATE_AGGREGATE" });
    roots.set(change.rootIri, change);
    this.checkOwnership({ roots });
    this.checkReferences(change);
    this.aggregates.set(change.context, roots);
  }

  private setContext({ context, update }: { readonly context: ContextDefinition; readonly update: boolean }) {
    checkContext(context);
    const exists = this.contexts.has(context.name);
    if (update && !exists) throw new LatticeError({ code: "UNKNOWN_CONTEXT" });
    if (!update && exists) throw new LatticeError({ code: "DUPLICATE_CONTEXT" });
    this.contexts.set(context.name, context);
  }

  private checkOwnership({ roots }: { readonly roots: ReadonlyMap<ConceptIri, AggregateDefinition> }) {
    const names = new Set<string>();
    const owned = new Set(roots.keys());
    const values = new Set<ConceptIri>();
    for (const { name, members } of roots.values()) {
      if (names.has(name)) throw new LatticeError({ code: "DUPLICATE_AGGREGATE" });
      names.add(name);
      for (const { iri, role } of members ?? []) {
        if (owned.has(iri) || (role === "entity" && values.has(iri))) {
          throw new LatticeError({ code: "OWNERSHIP_CONFLICT" });
        }
        (role === "entity" ? owned : values).add(iri);
      }
    }
  }

  private checkReferences({ context, rootIri, references }: AggregateDefinition) {
    const seen = new Set<string>();
    for (const { targetContext, targetRootIri } of references ?? []) {
      const key = JSON.stringify([targetContext, targetRootIri]);
      if ((context === targetContext && rootIri === targetRootIri) || seen.has(key)
        || !this.aggregates.get(targetContext)?.has(targetRootIri)) {
        throw new LatticeError({ code: "INVALID_AGGREGATE_REFERENCE" });
      }
      seen.add(key);
    }
  }
}
