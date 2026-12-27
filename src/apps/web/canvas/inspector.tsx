import { IndividualHeader, Individuals } from "./individuals";
import type { Inferences } from "../../../application/ports/ontology-validator.js";
import { InferenceDetails, RuleDetails } from "./rule-details";
import { ArrowDownLeft, ArrowLeft, ArrowRight, ArrowUpRight, Box, Braces, ChevronRight, FileCode2, GitCommitHorizontal, ListTree, Search, Unlink2 } from "lucide-react";
import type { DataProperty, ObjectProperty } from "../../../domain/ontology/property.js";
import { ValidationPanel } from "./validation-panel";
import { Ownership } from "./design/ownership";
import { DesignOverview } from "./design/overview";
import { useNavigation } from "./design/navigation";
import { useState } from "react";
import { Button } from "../components/ui/button";
import type { Model } from "./model-client";
import { terms } from "./terminology";
import { iriLabel } from "./iri-label";

type Choose = (args: { readonly iri: string | null }) => void;
type Property = ObjectProperty | DataProperty;

function ClassList({ classes, choose, incompatibleWith }: {
  readonly classes: readonly string[];
  readonly choose: Choose;
  readonly incompatibleWith?: string | undefined;
}) {
  return (
    <ul className="class-list">
      {classes.map(iri => (
        <li key={iri}><button type="button" onClick={() => choose({ iri })} title={iri}>
          <Box size={15} /><span>{iriLabel({ iri })}</span><ChevronRight size={14} />
        </button>
          {incompatibleWith && <p className="muted">
            Nothing can be both {iriLabel({ iri: incompatibleWith })} and {iriLabel({ iri })}.
          </p>}
        </li>
      ))}
    </ul>
  );
}

function PropertyList({ title, properties, choose }: {
  readonly title: string;
  readonly properties: readonly Property[];
  readonly choose: Choose;
}) {
  if (!properties.length) return null;
  return (
    <section className="inspector-section">
      <h3 title={properties[0] && "datatypeIri" in properties[0] ? "Data properties" : "Object properties"}>{title}<span className="count">{properties.length}</span></h3>
      <ul className="class-list property-list">
        {properties.map(property => {
          const { iri, domainIri } = property;
          const data = "datatypeIri" in property;
          return (
            <li key={iri}><button type="button" onClick={() => choose({ iri })} title={iri}>
              {data ? <Braces size={16} /> : <ArrowRight size={16} />}
              <span>{iriLabel({ iri })}<small>{iriLabel({ iri: domainIri })} {data
                ? `· xsd:${iriLabel({ iri: property.datatypeIri })}`
                : `→ ${iriLabel({ iri: property.rangeIri })}`}</small></span>
              <ChevronRight size={14} />
            </button></li>
          );
        })}
      </ul>
    </section>
  );
}

function PropertyDetails({ model, property, choose, children }: {
  readonly children: React.ReactNode;
  readonly model: Model; readonly property: Property; readonly choose: Choose;
}) {
  const { iri, domainIri } = property;
  const data = "datatypeIri" in property;
  const Icon = data ? Braces : ArrowRight;
  const reasons = model.projection.propertyDecisions?.filter(item => item.iri === iri).map(item => item.reason);
  return (
    <>
      <section className="inspector-section selected-section">
        <Button size="sm" variant="ghost" className="return-button" onClick={() => choose({ iri: null })}><ArrowLeft />Model overview</Button>
        <div className="selected-name"><span className="concept-glyph property-glyph"><Icon size={20} /></span><h3>{iriLabel({ iri })}</h3></div>
        <div className="iri-label" title={data ? "Data property IRI" : "Object property IRI"}>
          <Braces size={14} />{data ? "Attribute" : "Relationship"} identifier
        </div>
        <code className="iri-value">{iri}</code>
        {[...new Set(reasons)].map(reason =>
          <p key={reason} className="decision-reason"><strong>Why this {data ? "attribute" : "relationship"} exists</strong>{reason}</p>)}
      </section>
      {children}
      <section className="inspector-section">
        <h3 title="Domain">{data ? "Applies to" : "From type"}</h3>
        <ClassList classes={[domainIri]} choose={choose} />
      </section>
      {data ? (
        <section className="inspector-section">
          <h3 title="Datatype">Value type <code className="datatype">xsd:{iriLabel({ iri: property.datatypeIri })}</code></h3>
          <code className="iri-value">{property.datatypeIri}</code>
        </section>
      ) : (
        <section className="inspector-section">
          <h3 title="Range">To type</h3>
          <ClassList classes={[property.rangeIri]} choose={choose} />
        </section>
      )}
    </>
  );
}

function ModelOverview({ model, choose }: { readonly model: Model; readonly choose: Choose }) {
  const [query, setQuery] = useState("");
  const { classes } = model.projection;
  const visible = classes.filter(iri => iri.toLowerCase().includes(query.trim().toLowerCase()));
  const warningCount = model.coverageWarnings.length;
  return (
    <>
      <Ownership selection={null} choose={choose} />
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
        <h3 title={terms.type.technical}>Type index <span className="count">{classes.length}</span></h3>
        {classes.length > 0 && <label className="class-filter"><Search size={15} /><input type="search" aria-label="Filter types by name or identifier" placeholder="Find a type…" value={query} onChange={event => setQuery(event.target.value)} /></label>}
        <ClassList classes={visible} choose={choose} />
        {visible.length === 0 && <p className="muted">{query ? "No matching types." : "No named types."}</p>}
      </section>
      <PropertyList title="Relationships" properties={model.projection.objectProperties ?? []} choose={choose} />
      <PropertyList title="Attributes" properties={model.projection.dataProperties ?? []} choose={choose} />
    </>
  );
}

function ClassDetails({ model, iri, choose, children }: { readonly children: React.ReactNode; readonly model: Model; readonly iri: string; readonly choose: Choose }) {
  const { scope } = useNavigation();
  const { subclassEdges, disjointPairs, objectProperties = [] } = model.projection;
  const parents = subclassEdges.filter(edge => edge.child === iri).map(edge => edge.parent);
  const subclasses = subclassEdges.filter(edge => edge.parent === iri).map(edge => edge.child);
  const disjoint = disjointPairs.filter(pair => pair.includes(iri)).map(([left, right]) => left === iri ? right : left);
  const equivalents = model.projection.equivalentPairs?.filter(pair => pair.includes(iri)).map(([a, b]) => a === iri ? b : a);
  const relations: {
    readonly label: string;
    readonly technical: string;
    readonly values: readonly string[];
    readonly incompatibleWith?: string;
    readonly icon: typeof ArrowRight;
  }[] = [
    ...(equivalents?.length ? [{ ...terms.equivalent, values: equivalents, icon: ArrowRight }] : []),
    { ...terms.subclass, values: parents, icon: ArrowUpRight },
    { label: "More specific types", technical: "Direct subclasses", values: subclasses, icon: ArrowDownLeft },
    { ...terms.disjoint, label: terms.disjoint.label + " with", values: disjoint, incompatibleWith: iri, icon: Unlink2 },
  ];
  return (
    <>
      <section className="inspector-section selected-section">
        <Button size="sm" variant="ghost" className="return-button" onClick={() => choose({ iri: null })}><ArrowLeft />{scope.kind === "aggregate" ? "Aggregate overview" : "Model overview"}</Button>
        <div className="selected-name"><span className="concept-glyph"><Box size={20} /></span><h3>{iriLabel({ iri })}</h3></div>
        <div className="iri-label" title="Class IRI"><Braces size={14} />Type identifier</div>
        <code className="iri-value">{iri}</code>
        {model.projection.classDecisions?.filter(decision => decision.iri === iri).map(({ reason }) =>
          <p key={reason} className="decision-reason"><strong>Why this type exists</strong>{reason}</p>)}
        {model.projection.subclassRemovals?.filter(removal => removal.iri === iri).map(({ parentIri, reason }) =>
          <p key={JSON.stringify([parentIri, reason])} className="decision-reason">
            <strong title={parentIri}>Formerly a type of {iriLabel({ iri: parentIri })}</strong>{reason}
          </p>)}
      </section>
      {children}
      <Ownership selection={iri} choose={choose} />
      <PropertyList title="Attributes" properties={model.projection.dataProperties?.filter(p => p.domainIri === iri) ?? []} choose={choose} />
      <PropertyList title="Outgoing relationships" properties={objectProperties.filter(p => p.domainIri === iri)} choose={choose} />
      <PropertyList title="Incoming relationships" properties={objectProperties.filter(p => p.rangeIri === iri)} choose={choose} />
      {relations.map(({ label, technical, values, icon: Icon, incompatibleWith }) => (
        <section className="inspector-section relation-section" key={label}>
          <h3 title={technical}><Icon size={16} />{label}<span className="count">{values.length}</span></h3>
          {values.length > 0 ? <ClassList classes={values} choose={choose} incompatibleWith={incompatibleWith} />
            : <p className="muted">None explicitly defined</p>}
        </section>
      ))}
    </>
  );
}

export function Inspector({ model, selection, choose, inferences }: {
  readonly inferences: Inferences | undefined;
  readonly model: Model; readonly selection: string | null; readonly choose: Choose;
}) {
  const { scope, key } = useNavigation();
  const design = scope.kind !== "ontology" && selection === null;
  const property = model.projection.objectProperties?.find(p => p.iri === selection)
    ?? model.projection.dataProperties?.find(p => p.iri === selection);
  const individual = selection && model.projection.individuals?.includes(selection) && !model.projection.classes.includes(selection) && !property;
  const details = <>
    <Individuals model={model} selection={selection} choose={choose} />
    {inferences && <InferenceDetails model={model} selection={selection} choose={choose} inferences={inferences} />}
    <RuleDetails model={model} selection={selection} choose={choose} />
  </>;
  const subject = selection === null ? "Model"
    : property ? ("datatypeIri" in property ? "Attribute" : "Relationship")
    : individual ? terms.example.label : terms.type.label;
  return (
    <aside className="inspector" aria-label="Inspector">
      <header className="inspector-header"><ListTree size={18} /><h2>{design ? "Design" : subject} inspector</h2></header>
      <div className="inspector-body" key={key + selection}>
        <ValidationPanel model={model} selection={selection} choose={choose} />
        {design && <DesignOverview model={model} />}
        {!design && selection === null && details}
        {!design && selection === null && <ModelOverview model={model} choose={choose} />}
        {property && <PropertyDetails model={model} property={property} choose={choose}>{details}</PropertyDetails>}
        {selection && individual && <><IndividualHeader iri={selection} choose={choose} />{details}</>}
        {selection !== null && !property && !individual && <ClassDetails model={model} iri={selection} choose={choose}>{details}</ClassDetails>}
      </div>
    </aside>
  );
}
