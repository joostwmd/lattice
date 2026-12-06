import type { RdfStatement } from "../../ports/turtle-parser.js";
import type { ReadOntologyView } from "./contract.js";

const rdfType = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const rdfs = "http://www.w3.org/2000/01/rdf-schema#";
const owl = "http://www.w3.org/2002/07/owl#";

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

export function projectOntology({ statements }: { readonly statements: readonly RdfStatement[] }):
  Pick<ReadOntologyView, "projection" | "coverageWarnings"> {
  const classes = new Set<string>();
  const subclasses: RelationIndex = new Map();
  const disjoint: RelationIndex = new Map();
  const omittedPredicates = new Set<string>();

  for (const { subject, predicate, object } of statements) {
    if (subject.kind === "iri" && object.kind === "iri") {
      const from = subject.value;
      const to = object.value;
      if (predicate === rdfType && to === owl + "Ontology") continue;
      if (predicate === rdfType && (to === owl + "Class" || to === rdfs + "Class")) {
        classes.add(from);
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
    omittedPredicates.add(predicate);
  }

  return {
    projection: {
      classes: [...classes].sort(),
      subclassEdges: orderedPairs({ index: subclasses }).map(([child, parent]) => ({ child, parent })),
      disjointPairs: orderedPairs({ index: disjoint }),
    },
    coverageWarnings: [...omittedPredicates].sort().map(predicate =>
      `Some statements with predicate <${predicate}> are outside the named-class projection.`
    ),
  };
}
