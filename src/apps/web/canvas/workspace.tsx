import { useMemo, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import { ArrowRight, Box, Braces, Network, Spline } from "lucide-react";
import { OntologyGraph } from "./graph";
import { conclusions } from "./rule-details";
import { Inspector } from "./inspector";
import type { Model } from "./model-client";

export function ModelWorkspace({ model }: { readonly model: Model }) {
  const [showInferred, setShowInferred] = useState(false);
  const [showAsserted, setShowAsserted] = useState(true);
  const [chosen, setChosen] = useState<string | null>(null);
  const flow = useReactFlow();
  const projection = model.projection;
  const check = model.latestValidation;
  const available = check?.state === "completed" && check.report.consistency === "passed" ? check.report.inferences : undefined;
  const count = useMemo(() => available ? conclusions(available).length : 0, [available]);
  const inferences = showInferred && count ? available : undefined;
  const asserted = showAsserted || !inferences;
  const impossibleIris = useMemo(() => new Set(
    check?.state === "completed" && check.report.classSatisfiability === "failed" ? check.report.unsatisfiableClasses : [],
  ), [check]);
  const properties = projection.objectProperties ?? [];
  const attributes = projection.dataProperties ?? [];
  const selection = chosen !== null && (projection.classes.includes(chosen) ||
    properties.some(p => p.iri === chosen) || attributes.some(p => p.iri === chosen)) ? chosen : null;
  const classCount = projection.classes.length;
  const edgeCount = projection.subclassEdges.length + projection.disjointPairs.length + properties.length + (projection.equivalentPairs?.length ?? 0);

  function chooseFromInspector({ iri }: { readonly iri: string | null }) {
    setChosen(iri);
    if (iri !== null) {
      const property = properties.find(p => p.iri === iri);
      const domainIri = property?.domainIri ?? attributes.find(p => p.iri === iri)?.domainIri;
      const nodes = flow.getNodes().filter(({ data }) =>
        data.iri === iri || data.iri === domainIri || data.iri === property?.rangeIri);
      if (nodes.length) void flow.fitView({ nodes, maxZoom: 1.15, padding: 0.3 });
    }
  }

  return (
    <main className="workspace">
      <section className="graph-workspace" aria-labelledby="graph-heading">
        <header className="workspace-heading">
          <div className="graph-title">
            <h1 id="graph-heading">Ontology graph</h1>
            <div role="group" aria-label="Relationship visibility" className="layers">
              <label><input type="checkbox" checked={asserted} disabled={!inferences}
                onChange={event => setShowAsserted(event.target.checked)} />Asserted</label>
              <label className="inferred-toggle"><input type="checkbox" checked={!!inferences} disabled={!count}
                onChange={event => { setShowInferred(event.target.checked); setShowAsserted(true); }} />
                Inferred <span>{count}{available?.truncated && "+"}</span>
              </label>
            </div>
          </div>
          <div className="graph-totals">
            <span><Box />{classCount} {classCount === 1 ? "class" : "classes"}</span>
            <span className="summary-separator" />
            <span><Spline />{edgeCount} {edgeCount === 1 ? "relationship" : "relationships"}</span>
            {!!projection.rules?.length && <>
              <span className="summary-separator" />
              <span>{projection.rules.length} {projection.rules.length === 1 ? "rule" : "rules"}</span>
            </>}
            {attributes.length > 0 && <>
              <span className="summary-separator" />
              <span><Braces />{attributes.length} {attributes.length === 1 ? "attribute" : "attributes"}</span>
            </>}
          </div>
        </header>
        <div className="canvas">
          {classCount > 0
            ? <OntologyGraph key={model.revision + (available ? "-classified" : "")} projection={projection}
                asserted={asserted} showInferred={!!inferences} inferences={available} impossibleIris={impossibleIris} selection={selection} select={({ iri }) => setChosen(iri)} />
            : <div className="empty-graph"><Network size={32} /><h2>No named classes</h2><p>The model contains no classes in the asserted projection.</p></div>}
        </div>
        <div className="legend" aria-label="Graph legend">
          {asserted && <><span><ArrowRight className="subclass-line" size={23} />Subclass of</span>
          <span><i className="disjoint-line" />Disjoint with</span>
          {properties.length > 0 && <span><ArrowRight className="property-line" size={23} />Object property</span>}</>}
          {inferences && <span className="inferred-key"><i />Inferred by HermiT</span>}
        </div>
      </section>
      <Inspector inferences={inferences} model={model} selection={selection} choose={chooseFromInspector} />
    </main>
  );
}
