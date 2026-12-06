import { useMemo, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import { ArrowRight, Box, Network, Spline } from "lucide-react";
import { OntologyGraph } from "./graph";
import { Inspector } from "./inspector";
import type { Model } from "./model-client";

export function ModelWorkspace({ model }: { readonly model: Model }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const flow = useReactFlow();
  const projection = model.projection;
  const check = model.latestValidation;
  const impossibleIris = useMemo(() => new Set(
    check?.state === "completed" && check.report.classSatisfiability === "failed" ? check.report.unsatisfiableClasses : [],
  ), [check]);
  const selection = chosen !== null && projection.classes.includes(chosen) ? chosen : null;
  const classCount = projection.classes.length;
  const edgeCount = projection.subclassEdges.length + projection.disjointPairs.length;

  function chooseFromInspector({ iri }: { readonly iri: string | null }) {
    setChosen(iri);
    if (iri !== null) {
      const node = flow.getNodes().find(node => node.data.iri === iri);
      if (node) void flow.fitView({ nodes: [node], maxZoom: 1.15, padding: 0.3 });
    }
  }

  return (
    <main className="workspace">
      <section className="graph-workspace" aria-labelledby="graph-heading">
        <header className="workspace-heading">
          <h1 id="graph-heading">Ontology graph</h1>
          <div className="graph-totals">
            <span><Box />{classCount} {classCount === 1 ? "class" : "classes"}</span>
            <span className="summary-separator" />
            <span><Spline />{edgeCount} {edgeCount === 1 ? "relationship" : "relationships"}</span>
          </div>
        </header>
        <div className="canvas">
          {classCount > 0
            ? <OntologyGraph key={model.revision} projection={projection} impossibleIris={impossibleIris} selection={selection} select={({ iri }) => setChosen(iri)} />
            : <div className="empty-graph"><Network size={32} /><h2>No named classes</h2><p>The model contains no classes in the asserted projection.</p></div>}
        </div>
        <div className="legend" aria-label="Graph legend">
          <span><ArrowRight className="subclass-line" size={23} />Subclass of</span>
          <span><i className="disjoint-line" />Disjoint with</span>
        </div>
      </section>
      <Inspector model={model} selection={selection} choose={chooseFromInspector} />
    </main>
  );
}
