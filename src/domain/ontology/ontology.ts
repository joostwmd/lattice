import type { Aggregate } from "../design/aggregate.js";
import { changeBehavior, checkBehavior, type Behavior, type BehaviorChange } from "../design/behavior.js";
import type { BoundedContext } from "../design/bounded-context.js";
import { DomainDesign, type DesignChange } from "../design/domain-design.js";
import type { Fact } from "./fact.js";
import { checkRule, ruleKey, type Rule, type RuleDecision } from "./rule.js";
import { LatticeError } from "../errors.js";
import type { AssertedRelationships } from "./asserted-relationships.js";
import type { ConceptIri } from "./concept-iri.js";
import { supportedDatatypes, type DataProperty, type ObjectProperty, type PropertyDecision } from "./property.js";

export interface ClassDecision {
  readonly iri: ConceptIri;
  readonly reason: string;
}

export interface SubclassRemoval extends ClassDecision {
  readonly parentIri: ConceptIri;
}

type RelationshipChange =
  | { readonly kind: "addSubclassOf"; readonly iri: ConceptIri; readonly parentIri: ConceptIri }
  | { readonly kind: "addDisjointWith" | "removeDisjointWith"; readonly iri: ConceptIri; readonly otherIri: ConceptIri };

export type RelationshipDecision = RelationshipChange & { readonly reason: string };

export interface OntologyState extends AssertedRelationships, Behavior {
  readonly classes: readonly ConceptIri[];
  readonly objectProperties?: readonly ObjectProperty[] | undefined;
  readonly dataProperties?: readonly DataProperty[] | undefined;
  readonly individuals?: readonly string[] | undefined;
  readonly facts?: readonly Fact[] | undefined;
  readonly rules?: readonly Rule[] | undefined;
  readonly ruleDecisions?: readonly RuleDecision[] | undefined;
  readonly equivalentPairs?: readonly (readonly [string, string])[] | undefined;
  readonly propertyDecisions?: readonly PropertyDecision[] | undefined;
  readonly aggregates?: readonly Aggregate[] | undefined;
  readonly contexts?: readonly BoundedContext[] | undefined;
  readonly classDecisions?: readonly ClassDecision[] | undefined;
  readonly subclassRemovals?: readonly SubclassRemoval[] | undefined;
  readonly relationshipDecisions?: readonly RelationshipDecision[] | undefined;
}

export type OntologyChange =
  | { readonly kind: "addClass"; readonly iri: ConceptIri }
  | { readonly kind: "addSubclass"; readonly iri: ConceptIri; readonly parentIri: ConceptIri }
  | { readonly kind: "removeSubclassOf"; readonly iri: ConceptIri; readonly parentIri: ConceptIri }
  | Rule
  | RelationshipChange
  | ({ readonly kind: "defineObjectProperty" } & ObjectProperty)
  | ({ readonly kind: "defineDataProperty" } & DataProperty)
  | DesignChange;

function disjointKey({ iri, otherIri }: { readonly iri: ConceptIri; readonly otherIri: ConceptIri }) {
  return JSON.stringify([iri, otherIri].sort());
}

export class Ontology {
  private readonly individuals: Set<string>;
  private readonly classes: Set<ConceptIri>;
  private readonly properties = new Map<ConceptIri, ObjectProperty | DataProperty>();
  private readonly rules = new Set<string>();
  private readonly subclasses: Set<string>;
  private readonly disjoint: Set<string>;
  private readonly design: DomainDesign;
  private behavior: Behavior;

  private constructor(state: OntologyState) {
    const { classes, subclassEdges, disjointPairs, aggregates } = state;
    const { classDecisions = [], subclassRemovals = [], relationshipDecisions = [] } = state;
    this.classes = new Set(classes);
    this.individuals = new Set(state.individuals);
    this.subclasses = new Set(subclassEdges.map(({ child, parent }) => JSON.stringify([child, parent])));
    this.disjoint = new Set(disjointPairs.map(([iri, otherIri]) => disjointKey({ iri, otherIri })));
    for (const property of state.objectProperties ?? []) this.registerProperty(property);
    for (const property of state.dataProperties ?? []) this.registerProperty(property);
    for (const rule of state.rules ?? []) this.registerRule(rule);
    for (const decision of [...classDecisions, ...subclassRemovals, ...relationshipDecisions]) {
      if (!this.classes.has(decision.iri)) throw new LatticeError({ code: "INVALID_DESIGN" });
    }
    this.design = new DomainDesign({ classes: this.classes, contexts: state.contexts ?? [], aggregates: aggregates ?? [] });
    this.behavior = state;
    checkBehavior({ behavior: state, aggregates: aggregates ?? [] });
  }

  applyBehavior({ change, reason }: { readonly change: BehaviorChange; readonly reason: string }) {
    if (!reason.trim()) throw new LatticeError({ code: "INVALID_USE_CASE_INPUT" });
    this.behavior = changeBehavior({ behavior: this.behavior, aggregates: this.design.definitions(), change, reason });
  }

  static reconstitute(state: OntologyState) {
    return new Ontology(state);
  }

  private requireUnusedIri({ iri }: { readonly iri: ConceptIri }) {
    if (this.classes.has(iri) || this.properties.has(iri)) throw new LatticeError({ code: "IRI_IN_USE" });
  }

  private registerProperty(property: ObjectProperty | DataProperty) {
    this.requireUnusedIri(property);
    if (!this.classes.has(property.domainIri) || ("rangeIri" in property && !this.classes.has(property.rangeIri))) {
      throw new LatticeError({ code: "UNKNOWN_CLASS" });
    }
    if ("datatypeIri" in property && !supportedDatatypes.includes(property.datatypeIri)) {
      throw new LatticeError({ code: "UNSUPPORTED_DATATYPE" });
    }
    this.properties.set(property.iri, property);
  }

  private registerRule(rule: Rule) {
    checkRule({ rule, classes: this.classes, properties: this.properties, individuals: this.individuals });
    const key = ruleKey(rule);
    if (this.rules.has(key)) throw new LatticeError({ code: "RULE_ALREADY_ASSERTED" });
    this.rules.add(key);
  }

  private registerClass({ iri, parentIri }: { readonly iri: ConceptIri; readonly parentIri?: ConceptIri }) {
    this.requireUnusedIri({ iri });
    if (parentIri !== undefined) {
      if (!this.classes.has(parentIri)) throw new LatticeError({ code: "UNKNOWN_CLASS" });
      this.subclasses.add(JSON.stringify([iri, parentIri]));
    }
    this.classes.add(iri);
  }

  private requireDistinctClasses({ iri, target }: { readonly iri: ConceptIri; readonly target: ConceptIri }) {
    if (!this.classes.has(iri) || !this.classes.has(target)) throw new LatticeError({ code: "UNKNOWN_CLASS" });
    if (iri === target) throw new LatticeError({ code: "SAME_CLASS" });
  }

  apply({ change, reason }: { readonly change: OntologyChange; readonly reason: string }) {
    if (!reason.trim()) throw new LatticeError({ code: "INVALID_USE_CASE_INPUT" });
    switch (change.kind) {
      case "addPropertyChain":
      case "addKey":
      case "addClassExpression":
      case "addPropertyCharacteristic":
      case "addPropertyRelation":
      case "addRestriction":
      case "addInverseOf":
      case "defineClassExpression":
        return this.registerRule(change);
      case "defineContext":
      case "updateContext":
      case "defineAggregate":
      case "updateAggregate":
        return this.design.apply(change);
      case "defineObjectProperty":
      case "defineDataProperty":
        return this.registerProperty(change);
      case "addClass":
      case "addSubclass":
        return this.registerClass(change);
      case "addSubclassOf": {
        this.requireDistinctClasses({ iri: change.iri, target: change.parentIri });
        const edge = JSON.stringify([change.iri, change.parentIri]);
        if (this.subclasses.has(edge)) throw new LatticeError({ code: "SUBCLASS_ALREADY_ASSERTED" });
        this.subclasses.add(edge);
        return;
      }
      case "removeSubclassOf":
        if (!this.subclasses.delete(JSON.stringify([change.iri, change.parentIri]))) {
          throw new LatticeError({ code: "SUBCLASS_NOT_ASSERTED" });
        }
        return;
      case "addDisjointWith": {
        this.requireDistinctClasses({ iri: change.iri, target: change.otherIri });
        const pair = disjointKey(change);
        if (this.disjoint.has(pair)) throw new LatticeError({ code: "DISJOINT_ALREADY_ASSERTED" });
        this.disjoint.add(pair);
        return;
      }
      case "removeDisjointWith":
        if (!this.disjoint.delete(disjointKey(change))) throw new LatticeError({ code: "DISJOINT_NOT_ASSERTED" });
    }
  }
}
