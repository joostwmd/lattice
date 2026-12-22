import { ArrowDownLeft, ArrowLeft, ArrowUpRight, Box, Braces, ChevronRight, FileCode2, GitCommitHorizontal, ListTree, Search, Unlink2 } from "lucide-react";
import { ValidationPanel } from "./validation-panel";
import { DomainDesign } from "./domain-design";
import { useState } from "react";
import { Button } from "../components/ui/button";
import type { Model } from "./model-client";
import { iriLabel } from "./iri-label";

type Choose = (args: { readonly iri: string | null }) => void;

function ClassList({ classes, choose }: { readonly classes: readonly string[]; readonly choose: Choose }) {
  return (
    <ul className="class-list">
      {classes.map(iri => (
        <li key={iri}><button type="button" onClick={() => choose({ iri })} title={iri}>
          <Box size={15} /><span>{iriLabel({ iri })}</span><ChevronRight size={14} />
        </button></li>
      ))}
    </ul>
  );
}

function ModelOverview({ model, choose }: { readonly model: Model; readonly choose: Choose }) {
  const [query, setQuery] = useState("");
  const { classes } = model.projection;
  const visible = classes.filter(iri => iri.toLowerCase().includes(query.trim().toLowerCase()));
  const warningCount = model.coverageWarnings.length;
  return (
    <>
      <DomainDesign model={model} selection={null} choose={choose} />
      <section className="inspector-section source-section">
        <h3>Source</h3>
        <div className="source-file"><FileCode2 size={18} /><code>ontology.ttl</code></div>
        <details className="revision">
          <summary><span><GitCommitHorizontal size={15} />Revision</span><code>{model.revision.slice(0, 10)}</code><ChevronRight size={14} /></summary>
          <code className="full-revision">{model.revision}</code>
        </details>
      </section>
      <section className="inspector-section">
        <h3>Coverage</h3>
        <p className="coverage-summary">{warningCount === 0 ? "No coverage warnings" : `${warningCount} coverage warning${warningCount === 1 ? "" : "s"}`}</p>
        {warningCount > 0 && <ul className="warning-list">{model.coverageWarnings.map(warning => <li key={warning}>{warning}</li>)}</ul>}
      </section>
      <section className="inspector-section index-section">
        <h3>Class index <span className="count">{classes.length}</span></h3>
        {classes.length > 0 && <label className="class-filter"><Search size={15} /><input type="search" aria-label="Filter classes by name or IRI" placeholder="Find a class…" value={query} onChange={event => setQuery(event.target.value)} /></label>}
        <ClassList classes={visible} choose={choose} />
        {visible.length === 0 && <p className="muted">{query ? "No matching classes." : "No named classes."}</p>}
      </section>
    </>
  );
}

function ClassDetails({ model, iri, choose }: { readonly model: Model; readonly iri: string; readonly choose: Choose }) {
  const { subclassEdges, disjointPairs } = model.projection;
  const parents = subclassEdges.filter(edge => edge.child === iri).map(edge => edge.parent);
  const children = subclassEdges.filter(edge => edge.parent === iri).map(edge => edge.child);
  const disjoint = disjointPairs.filter(pair => pair.includes(iri)).map(([left, right]) => left === iri ? right : left);
  const relations = [
    { title: "Subclass of", values: parents, icon: ArrowUpRight },
    { title: "Direct subclasses", values: children, icon: ArrowDownLeft },
    { title: "Disjoint with", values: disjoint, icon: Unlink2 },
  ];
  return (
    <>
      <section className="inspector-section selected-section">
        <Button size="sm" variant="ghost" className="return-button" onClick={() => choose({ iri: null })}><ArrowLeft />Model overview</Button>
        <div className="selected-name"><span className="concept-glyph"><Box size={20} /></span><h3>{iriLabel({ iri })}</h3></div>
        <div className="iri-label"><Braces size={14} />Class IRI</div>
        <code className="iri-value">{iri}</code>
        {model.projection.classDecisions?.filter(decision => decision.iri === iri).map(({ reason }) =>
          <p key={reason} className="decision-reason"><strong>Why this class exists</strong>{reason}</p>)}
        {model.projection.subclassRemovals?.filter(removal => removal.iri === iri).map(({ parentIri, reason }) =>
          <p key={JSON.stringify([parentIri, reason])} className="decision-reason">
            <strong title={parentIri}>Removed parent · {iriLabel({ iri: parentIri })}</strong>{reason}
          </p>)}
      </section>
      <DomainDesign model={model} selection={iri} choose={choose} />
      {relations.map(({ title, values, icon: Icon }) => (
        <section className="inspector-section relation-section" key={title}>
          <h3><Icon size={16} />{title}<span className="count">{values.length}</span></h3>
          {values.length > 0 ? <ClassList classes={values} choose={choose} /> : <p className="muted">None asserted</p>}
        </section>
      ))}
    </>
  );
}

export function Inspector({ model, selection, choose }: {
  readonly model: Model; readonly selection: string | null; readonly choose: Choose;
}) {
  return (
    <aside className="inspector" aria-label="Inspector">
      <header className="inspector-header"><ListTree size={18} /><h2>{selection === null ? "Model inspector" : "Class inspector"}</h2></header>
      <div className="inspector-body" key={selection}>
        <ValidationPanel model={model} selection={selection} choose={choose} />
        {selection === null
          ? <ModelOverview model={model} choose={choose} />
          : <ClassDetails model={model} iri={selection} choose={choose} />}
      </div>
    </aside>
  );
}
