import type { Rule } from "../../domain/ontology/rule.js";
import { readDesign } from "../design/design-mapper.js";
import { readFacts, type FactObserver } from "./fact-mapper.js";
import { readRules } from "./rule-mapper.js";
import type { RdfStatement } from "../ports/turtle-parser.js";
import { isDesignAnnotation, readAnnotations } from "./annotations.js";
import { readProperties } from "./property-mapper.js";
import { owl, rdfType, rdfs } from "./rdf-vocabulary.js";

type RelationIndex = Map<string, Set<string>>;

function addRelation({ index, from, to }: {
  readonly index: RelationIndex;
  readonly from: string;
  readonly to: string;
}): void {
  const targets = index.get(from);
  if (targets) targets.add(to);
  else index.set(from, new Set([to]));
}

function orderedPairs({ index }: { readonly index: RelationIndex }): [string, string][] {
  const pairs: [string, string][] = [];
  for (const from of [...index.keys()].sort()) {
    for (const to of [...index.get(from)!].sort()) pairs.push([from, to]);
  }
  return pairs;
}

export function projectOntology({ statements, onRule, onFact }: {
  readonly onFact?: FactObserver;
  readonly statements: readonly RdfStatement[];
  readonly onRule?: (input: { readonly rule: Rule; readonly statement: RdfStatement }) => void;
}) {
  const classes = new Set<string>();
  const subclasses: RelationIndex = new Map();
  const equivalents: RelationIndex = new Map();
  const disjoint: RelationIndex = new Map();
  const remaining: RdfStatement[] = [];
  const design = readDesign({ statements });

  for (const statement of statements) {
    if (design.consumed.has(statement) || isDesignAnnotation(statement)) continue;
    const { subject, predicate, object } = statement;
    if (subject.kind === "iri" && object.kind === "iri") {
      const from = subject.value;
      const to = object.value;
      if (predicate === rdfType && to === owl + "Ontology") continue;
      if (predicate === rdfType && (to === owl + "Class" || to === rdfs + "Class")) {
        classes.add(from);
        continue;
      }
      if (predicate === owl + "equivalentClass") {
        classes.add(from);
        classes.add(to);
        addRelation({ index: equivalents, from: from <= to ? from : to, to: from <= to ? to : from });
        continue;
      }
      if (predicate === rdfs + "subClassOf" || predicate === owl + "disjointWith") {
        classes.add(from);
        classes.add(to);
        if (predicate === rdfs + "subClassOf") {
          addRelation({ index: subclasses, from, to });
        } else {
          // Either orientation asserts the same disjoint pair.
          addRelation({ index: disjoint, from: from <= to ? from : to, to: from <= to ? to : from });
        }
        continue;
      }
    }
    remaining.push(statement);
  }

  const { objectProperties, dataProperties, warnings, consumed } = readProperties({ statements: remaining, classes });
  for (const { domainIri, rangeIri } of objectProperties) {
    classes.add(domainIri);
    classes.add(rangeIri);
  }
  for (const { domainIri } of dataProperties) classes.add(domainIri);
  const properties = new Map([...objectProperties, ...dataProperties].map(p => [p.iri, p]));
  const facts = readFacts({ statements: remaining, classes, properties, consumed, onFact });
  const rules = readRules({ statements: remaining, classes, properties, consumed, onRule, individuals: new Set(facts.individuals) });
  const omittedPredicates = new Set(remaining.filter(statement => !consumed.has(statement)).map(item => item.predicate));
  const predicateWarnings = [...omittedPredicates].sort().map(predicate =>
    `Some statements with predicate <${predicate}> are outside the supported projection.`
  );
  return {
    projection: {
      ...facts,
      ...design.projection,
      ...readAnnotations({ statements }),
      ...(rules.length ? { rules } : {}),
      ...(equivalents.size ? { equivalentPairs: orderedPairs({ index: equivalents }) } : {}),
      ...(objectProperties.length ? { objectProperties } : {}),
      ...(dataProperties.length ? { dataProperties } : {}),
      classes: [...classes].sort(),
      subclassEdges: orderedPairs({ index: subclasses }).map(([child, parent]) => ({ child, parent })),
      disjointPairs: orderedPairs({ index: disjoint }),
    },
    coverageWarnings: [...warnings, ...predicateWarnings],
  };
}
