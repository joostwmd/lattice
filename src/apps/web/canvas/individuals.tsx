import { ArrowLeft, ArrowUpRight, Braces, ChevronRight, UserRound } from "lucide-react";
import { factKey } from "../../../domain/ontology/fact";
import { Button } from "../components/ui/button";
import { describeRelation, terms } from "./terminology";
import { iriLabel } from "./iri-label";
import type { Model } from "./model-client";

type Props = {
  readonly model: Model;
  readonly selection: string | null;
  readonly choose: (input: { readonly iri: string | null }) => void;
};

export function IndividualHeader({ iri, choose }: Pick<Props, "choose"> & { readonly iri: string }) {
  return <section className="inspector-section selected-section">
    <Button size="sm" variant="ghost" className="return-button" onClick={() => choose({ iri: null })}>
      <ArrowLeft />Model overview
    </Button>
    <div className="selected-name"><span className="concept-glyph"><UserRound size={20} /></span><h3>{iriLabel({ iri })}</h3></div>
    <div className="iri-label" title="Individual IRI"><Braces size={14} />Example identifier</div>
    <code className="iri-value">{iri}</code>
  </section>;
}

export function Individuals({ model, selection, choose }: Props) {
  const { individuals, facts = [] } = model.projection;
  if (!individuals?.length) return null;
  if (!selection) return <section className="inspector-section individuals">
    <h3 title={terms.example.technical}>Examples <span className="count">{individuals.length}</span></h3>
    <ul className="class-list">{individuals.map(iri => <li key={iri}>
      <button type="button" onClick={() => choose({ iri })} title={iri}>
        <UserRound size={15} /><span>{iriLabel({ iri })}</span><ChevronRight size={14} />
      </button>
    </li>)}</ul>
  </section>;

  const links = facts.flatMap(fact => {
    const iris = [fact.iri];
    let text = iriLabel(fact);
    if ("classIri" in fact) {
      iris.push(fact.classIri);
      text = describeRelation({ kind: "instance", left: text, right: iriLabel({ iri: fact.classIri }) });
    } else if ("otherIri" in fact) {
      iris.push(fact.otherIri);
      text += (fact.kind === "addSameAs" ? " is the same as " : " is different from ") + iriLabel({ iri: fact.otherIri });
    } else {
      if ("objectIri" in fact) iris.push(fact.objectIri);
      iris.push(fact.propertyIri);
      text += (fact.negative ? " ↛ " : " → ") + iriLabel({ iri: fact.propertyIri }) + " → " + ("objectIri" in fact
        ? iriLabel({ iri: fact.objectIri }) : JSON.stringify(fact.value) + " (xsd:" + iriLabel({ iri: fact.datatypeIri }) + ")");
    }
    if ("negative" in fact && fact.negative) text = "Explicit denial · " + text;
    if (!iris.includes(selection)) return [];
    const title = [...("classIri" in fact ? [terms.instance.technical] : []), ...iris].join("\n");
    const target = iris.find(iri => iri !== selection);
    return [<li key={factKey(fact)}>{target
      ? <button title={title} onClick={() => choose({ iri: target })}><span>{text}</span><ArrowUpRight size={14} /></button>
      : <p>{text}</p>}</li>];
  });
  if (!links.length && !individuals.includes(selection)) return null;
  return <section className="inspector-section rules">
    <h3 title={terms.asserted.technical}>{terms.asserted.label} facts <span className="count">{links.length}</span></h3>
    {links.length ? <ul className="rule-list">{links}</ul> : <p className="muted">No explicit facts.</p>}
  </section>;
}
