import { LatticeError } from "../errors.js";
import type { ConceptIri } from "../ontology/concept-iri.js";
import { checkAggregate, type Aggregate, type AggregateDefinition } from "./aggregate.js";

export class DomainDesign {
  private readonly classes: ReadonlySet<ConceptIri>;
  private readonly byContext = new Map<string, { names: Set<string>; roots: Set<ConceptIri> }>();

  constructor({ classes, aggregates }: {
    readonly classes: ReadonlySet<ConceptIri>;
    readonly aggregates: readonly Aggregate[];
  }) {
    this.classes = classes;
    for (const aggregate of aggregates) this.registerAggregate(aggregate);
  }

  registerAggregate(definition: AggregateDefinition) {
    checkAggregate({ definition, classes: this.classes });
    const { context, name, rootIri } = definition;
    const scope = this.byContext.get(context) ?? { names: new Set<string>(), roots: new Set<ConceptIri>() };
    if (scope.names.has(name) || scope.roots.has(rootIri)) {
      throw new LatticeError({ code: "DUPLICATE_AGGREGATE" });
    }
    scope.names.add(name);
    scope.roots.add(rootIri);
    this.byContext.set(context, scope);
  }
}
