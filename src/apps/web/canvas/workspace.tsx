import { useMemo, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import { ArrowRight, Box, Braces, Network, Spline } from "lucide-react";
import { OntologyGraph } from "./graph";
import { conclusions } from "./rule-details";
import { terms } from "./terminology";
import { Inspector } from "./inspector";
import type { Model } from "./model-client";
import { Breadcrumbs, CanvasNavigation, useCanvasNavigation } from "./design/navigation";
import { DesignView } from "./design/view";
import "./design/design.css";

export function ModelWorkspace({ model }: { readonly model: Model }) {
  const [showInferred, setShowInferred] = useState(false);
  const [showAsserted, setShowAsserted] = useState(true);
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
  const navigation = useCanvasNavigation({ projection, impossibleIris });
  const { iri: chosen, select, scope, viewport } = navigation;
  const properties = projection.objectProperties ?? [];
  const attributes = projection.dataProperties ?? [];
  const selection = chosen !== null && (projection.classes.includes(chosen) || projection.individuals?.includes(chosen) ||
    properties.some(p => p.iri === chosen) || attributes.some(p => p.iri === chosen)) ? chosen : null;
  const classCount = projection.classes.length;
  const edgeCount = projection.subclassEdges.length + projection.disjointPairs.length + properties.length + (projection.equivalentPairs?.length ?? 0);

  function chooseFromInspector({ iri }: { readonly iri: string | null }) {
    select({ iri });
    if (iri !== null) {
      const property = properties.find(p => p.iri === iri);
      const domainIri = property?.domainIri ?? attributes.find(p => p.iri === iri)?.domainIri;
      const types = new Set(projection.facts?.flatMap(fact => fact.kind === "addType" && fact.iri === iri ? [fact.classIri] : []));
      const nodes = flow.getNodes().filter(({ data }) =>
        data.iri === iri || (typeof data.iri === "string" && types.has(data.iri)) || data.iri === domainIri || data.iri === property?.rangeIri);
      if (nodes.length) void flow.fitView({ nodes, maxZoom: 1.15, padding: 0.3 });
    }
  }

  return (
    <CanvasNavigation.Provider value={navigation}>
      <main className="workspace">
        {scope.kind !== "ontology" ? <DesignView model={model} /> : <>
          <section className="graph-workspace" aria-labelledby="graph-heading">
            <header className="workspace-heading">
              <Breadcrumbs />
              <div className="graph-title">
                <h1 id="graph-heading">Ontology graph</h1>
                <div role="group" aria-label="Relationship visibility" className="layers">
                  <label title={terms.asserted.technical}><input type="checkbox" checked={asserted} disabled={!inferences}
                    onChange={event => setShowAsserted(event.target.checked)} />{terms.asserted.label}</label>
                  <label className="inferred-toggle" title={terms.inferred.technical}><input type="checkbox" checked={!!inferences} disabled={!count}
                    onChange={event => { setShowInferred(event.target.checked); setShowAsserted(true); }} />
                    {terms.inferred.label} <span>{count}{available?.truncated && "+"}</span>
                  </label>
                </div>
              </div>
              <div className="graph-totals">
                <span title={terms.type.technical}><Box />{classCount} {classCount === 1 ? "type" : "types"}</span>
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
                ? <OntologyGraph key={model.revision + (available ? "-classified" : "")} projection={projection} viewport={viewport}
                    asserted={asserted} showInferred={!!inferences} inferences={available} impossibleIris={impossibleIris} selection={selection} select={select} />
                : <div className="empty-graph"><Network size={32} /><h2>No named types</h2><p>No types are explicitly defined in the model.</p></div>}
            </div>
            <div className="legend" aria-label="Graph legend">
              {asserted && <><span title={terms.subclass.technical}><ArrowRight className="subclass-line" size={23} />{terms.subclass.label}</span>
              <span title={terms.disjoint.technical}><i className="disjoint-line" />{terms.disjoint.label}</span>
              {!!projection.equivalentPairs?.length && <span title={terms.equivalent.technical}>≡ {terms.equivalent.label}</span>}
              {properties.length > 0 && <span title="Object property"><ArrowRight className="property-line" size={23} />Relationship</span>}</>}
              {inferences && <span className="inferred-key" title={terms.inferred.technical}><i />{terms.inferred.label}</span>}
            </div>
          </section>
          <Inspector inferences={inferences} model={model} selection={selection} choose={chooseFromInspector} />
        </>}
      </main>
    </CanvasNavigation.Provider>
  );
}
