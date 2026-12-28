import { LatticeError } from "../../domain/errors.js";
import { aggregateProperty } from "../design/design-mapper.js";
import { planDesign } from "../design/plan-design.js";
import { Ontology, type OntologyState } from "../../domain/ontology/ontology.js";
import { checkFact, factKey } from "../../domain/ontology/fact.js";
import { ruleKey } from "../../domain/ontology/rule.js";
import { xsd } from "../../domain/ontology/property.js";
import type { Assertion, NamedAssertion, RdfStatement, Removal, Rename, TurtleEdit } from "../ports/turtle-parser.js";
import { changeAssertions, editReason, isDeclaration, isDesignAnnotation, ruleDecisionSchema } from "./annotations.js";
import type { ChangeStep } from "./change-proposal.js";
import { factAssertion } from "./fact-mapper.js";
import { projectOntology } from "./project-ontology.js";
import { owl, rdf, rdfType, rdfs } from "./rdf-vocabulary.js";

const reservedNamespaces = [
  "urn:lattice:", owl, rdfs, rdf, xsd,
];

function checkNewIri({ iri, statements }: { readonly iri: string; readonly statements: readonly RdfStatement[] }) {
  const inUse = statements.some(({ subject, predicate, object }) =>
    (subject.kind === "iri" && subject.value === iri) || predicate === iri
    || (object.kind === "iri" && object.value === iri) || (object.kind === "literal" && object.datatype === iri));
  if (inUse || reservedNamespaces.some(namespace => iri.startsWith(namespace))) {
    throw new LatticeError({ code: "IRI_IN_USE" });
  }
}

function removalKey({ subject, predicate, object }: Removal) {
  return JSON.stringify([subject, predicate, object.kind, object.value,
    ...(object.kind === "literal" ? [object.datatype, object.language ?? ""] : [])]);
}

function removal({ subject, predicate, object }: RdfStatement): Removal {
  return { subject: subject.kind === "iri" ? subject.value : subject, predicate, object };
}

function named({ subject, predicate, value }: { readonly subject: string; readonly predicate: string; readonly value: string }): NamedAssertion {
  return { subject, predicate, object: { kind: "iri", value } };
}

function asserted({ assertion, statements, symmetric }: {
  readonly assertion: NamedAssertion; readonly statements: readonly RdfStatement[]; readonly symmetric: boolean;
}) {
  const { subject, predicate, object } = assertion;
  const matches = statements.filter(s => {
    if (s.subject.kind !== "iri" || s.predicate !== predicate) return false;
    if (s.object.kind !== "iri") return false;
    return (s.subject.value === subject && s.object.value === object.value)
      || (symmetric && s.subject.value === object.value && s.object.value === subject);
  });
  return [...new Map(matches.map(s => [s.subject.value, removal(s)])).values()];
}

function checkEntity({ iri, projection }: { readonly iri: string; readonly projection: OntologyState }) {
  const roles = [projection.classes.includes(iri), projection.individuals?.includes(iri),
    projection.objectProperties?.some(p => p.iri === iri), projection.dataProperties?.some(p => p.iri === iri)].filter(Boolean);
  if (roles.length > 1) throw new LatticeError({ code: "UNSUPPORTED_EDIT" });
  if (!roles.length || reservedNamespaces.some(ns => iri.startsWith(ns))) throw new LatticeError({ code: "UNKNOWN_ENTITY" });
}

function removeEntity({ iri, statements, projection }: {
  readonly iri: string; readonly statements: readonly RdfStatement[]; readonly projection: OntologyState;
}) {
  if (projection.aggregates?.some(a => a.members?.some(m => m.iri === iri)
    || a.references?.some(r => r.targetRootIri === iri))) throw new LatticeError({ code: "ENTITY_REFERENCED" });
  const property = projection.objectProperties?.some(p => p.iri === iri) || projection.dataProperties?.some(p => p.iri === iri);
  const removed: Removal[] = [];
  const types = new Set([owl + "Class", rdfs + "Class", owl + "NamedIndividual", owl + "ObjectProperty", owl + "DatatypeProperty"]);
  for (const s of statements) {
    if (s.predicate === iri || (s.object.kind === "iri" && s.object.value === iri)
      || (s.object.kind === "literal" && s.object.datatype === iri)) throw new LatticeError({ code: "ENTITY_REFERENCED" });
    if (s.subject.kind !== "iri" || s.subject.value !== iri) continue;
    const declaration = s.predicate === rdfType && s.object.kind === "iri" && types.has(s.object.value);
    const endpoint = property && s.object.kind === "iri" && [rdfs + "domain", rdfs + "range"].includes(s.predicate);
    const reason = ["urn:lattice:changeReason", "urn:lattice:propertyReason", "urn:lattice:relationshipDecision",
      "urn:lattice:removedSubclassOf"].includes(s.predicate);
    if (!declaration && !endpoint && !reason) throw new LatticeError({ code: "ENTITY_REFERENCED" });
    removed.push(removal(s));
  }
  if (!removed.length) throw new LatticeError({ code: "UNKNOWN_ENTITY" });
  return removed;
}

// Structured decisions contain references inside JSON strings. Keep free text,
// typed data and the history of prior edits verbatim.
function renamedDecision({ statement, rename }: { readonly statement: RdfStatement; readonly rename: Rename }) {
  const { subject, predicate, object } = statement;
  if (subject.kind !== "iri" || object.kind !== "literal" ||
    ![aggregateProperty, "urn:lattice:ruleDecision", "urn:lattice:relationshipDecision", "urn:lattice:removedSubclassOf"].includes(predicate)) return;
  let changed = false;
  const data = JSON.parse(object.value, function (key, value) {
    if (key.endsWith("Iris") && Array.isArray(value)) {
      return value.map(item => {
        if (item !== rename.iri) return item;
        changed = true;
        return rename.newIri;
      });
    }
    if (value === rename.iri && (key === "iri" || key.endsWith("Iri") || (key === "value" && this.kind === "iri"))) {
      changed = true;
      return rename.newIri;
    }
    return value;
  });
  if (changed) return { subject: subject.value === rename.iri ? rename.newIri : subject.value, predicate,
    object: { kind: "literal" as const, value: JSON.stringify(data) } };
}

export function planEdit({ change, reason, statements }: {
  readonly change: ChangeStep; readonly reason: string; readonly statements: readonly RdfStatement[];
}): Omit<TurtleEdit, "document"> {
  const removed: Removal[] = [];
  const removingRule = change.kind === "removeRule" ? ruleKey(change.rule) : undefined;
  const removingFact = change.kind === "removeFact" ? factKey(change.fact) : undefined;
  const { projection } = projectOntology({
    statements,
    onRule: ({ rule, statement }) => {
      if (removingRule && ruleKey(rule) === removingRule) removed.push(removal(statement));
    },
    onFact: ({ fact, statement }) => {
      if (removingFact && factKey(fact) === removingFact) removed.push(removal(statement));
    },
  });
  const ontology = Ontology.reconstitute(projection);
  const added: Assertion[] = [];
  let rename: Rename | undefined;
  switch (change.kind) {
    case "defineContext":
    case "defineAggregate":
    case "updateContext":
    case "updateAggregate":
      ontology.apply({ change, reason });
      return planDesign({ statements, change, reason });
    case "defineCommand":
    case "updateCommand":
    case "defineDomainEvent":
    case "updateDomainEvent":
    case "defineReaction":
    case "updateReaction":
      if (change.kind.startsWith("define")) checkNewIri({ iri: change.iri, statements });
      ontology.applyBehavior({ change, reason });
      return planDesign({ statements, change, reason });
    case "migrateDesign":
    case "removeBehavior": {
      if (change.kind === "removeBehavior") ontology.applyBehavior({ change, reason });
      const design = planDesign({ statements, change, reason });
      added.push(...design.added);
      removed.push(...design.removed);
      break;
    }
    case "addIndividual":
      checkNewIri({ iri: change.iri, statements });
      added.push(named({ subject: change.iri, predicate: rdfType, value: owl + "NamedIndividual" }));
      if (change.classIri) {
        if (!projection.classes.includes(change.classIri)) throw new LatticeError({ code: "UNKNOWN_CLASS" });
        added.push(named({ subject: change.iri, predicate: rdfType, value: change.classIri }));
      }
      break;
    case "removeFact":
    case "addType":
    case "addObjectAssertion":
    case "addDataAssertion":
    case "addSameAs":
    case "addDifferentFrom": {
      const removing = change.kind === "removeFact";
      const fact = removing ? change.fact : change;
      checkFact({ state: projection, fact, removing });
      if (removing && !removed.length) throw new LatticeError({ code: "NOT_ASSERTED" });
      if (!removing) added.push(factAssertion(fact));
      break;
    }
    case "removeSubclassOf":
    case "removeDisjointWith": {
      ontology.apply({ change, reason });
      const symmetric = change.kind === "removeDisjointWith";
      const assertion = named({ subject: change.iri, predicate: symmetric ? owl + "disjointWith" : rdfs + "subClassOf",
        value: symmetric ? change.otherIri : change.parentIri });
      removed.push(...asserted({ assertion, statements, symmetric }));
      if (!removed.length) throw new LatticeError({ code: "UNSUPPORTED_EDIT" });
      added.push(...changeAssertions({ statements, change, reason }));
      break;
    }
    case "addEquivalentClass":
    case "removeEquivalentClass": {
      if (!projection.classes.includes(change.iri) || !projection.classes.includes(change.otherIri)) {
        throw new LatticeError({ code: "UNKNOWN_CLASS" });
      }
      if (change.iri === change.otherIri) throw new LatticeError({ code: "SAME_CLASS" });
      const assertion = named({ subject: change.iri, predicate: owl + "equivalentClass", value: change.otherIri });
      const matches = asserted({ assertion, statements, symmetric: true });
      if (change.kind === "removeEquivalentClass") {
        if (!matches.length) throw new LatticeError({ code: "NOT_ASSERTED" });
        removed.push(...matches);
      } else {
        if (matches.length) throw new LatticeError({ code: "RULE_ALREADY_ASSERTED" });
        added.push(assertion);
      }
      break;
    }
    case "removeRule":
      if (!removed.length) throw new LatticeError({ code: "NOT_ASSERTED" });
      for (const s of statements) {
        if (s.predicate !== "urn:lattice:ruleDecision" || s.object.kind !== "literal") continue;
        if (ruleKey(ruleDecisionSchema.parse(JSON.parse(s.object.value)).rule) === removingRule) removed.push(removal(s));
      }
      break;
    case "removeEntity":
      checkEntity({ iri: change.iri, projection });
      removed.push(...removeEntity({ iri: change.iri, statements, projection }));
      break;
    case "renameEntity":
      checkEntity({ iri: change.iri, projection });
      checkNewIri({ iri: change.newIri, statements });
      rename = { iri: change.iri, newIri: change.newIri };
      for (const statement of statements.filter(isDesignAnnotation)) {
        const replacement = renamedDecision({ statement, rename });
        if (!replacement) continue;
        removed.push(removal(statement));
        added.push(replacement);
      }
      break;
    default:
      if (change.kind === "addClass" || change.kind === "addSubclass"
        || change.kind === "defineObjectProperty" || change.kind === "defineDataProperty") {
        checkNewIri({ iri: change.iri, statements });
      }
      ontology.apply({ change, reason });
      return { added: changeAssertions({ statements, change, reason }), removed: [] };
  }
  const unique = new Map(removed.map(item => [removalKey(item), item]));
  if (unique.size && !rename) {
    const remaining = statements.filter(s => !unique.has(removalKey(removal(s))));
    const after = projectOntology({ statements: remaining }).projection;
    const deleted = change.kind === "removeEntity" ? change.iri : undefined;
    const classes = new Set(after.classes), individuals = new Set(after.individuals);
    if (projection.classes.some(iri => iri !== deleted && !classes.has(iri)) ||
      projection.individuals?.some(iri => iri !== deleted && !individuals.has(iri))) {
      throw new LatticeError({ code: "UNSUPPORTED_EDIT" });
    }
  }
  if (change.kind === "removeDisjointWith" || change.kind === "removeSubclassOf") {
    return { added, removed: [...unique.values()] };
  }
  if (!statements.some(s => s.subject.value === editReason && isDeclaration(s))) {
    added.push(named({ subject: editReason, predicate: rdfType, value: owl + "AnnotationProperty" }));
  }
  added.push({ subject: "urn:lattice:decisions", predicate: editReason,
    object: { kind: "literal", value: JSON.stringify({ change, reason }) } });
  return { added, removed: [...unique.values()], ...(rename ? { rename } : {}) };
}
