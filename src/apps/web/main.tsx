import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { ArrowRight, Box, FileWarning, Folder, LockKeyhole, Network, RefreshCw, Spline } from "lucide-react";
import { Button } from "./components/ui/button";
import { OntologyGraph } from "./graph";
import { Inspector } from "./inspector";
import { useModel, type Model } from "./model";
import "@xyflow/react/dist/style.css";
import "./styles.css";

function Brand() {
  return (
    <div className="brand">
      <svg viewBox="0 0 31 32" width="31" height="32" fill="none" aria-hidden="true">
        <g stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
          <path d="m3 8 12.5-6L28 8l-12.5 6L3 8Z" />
          <path d="m3 15 12.5 6L28 15M3 22l12.5 6L28 22" />
        </g>
      </svg>
      <span>Lattice</span>
    </div>
  );
}

function ModelWorkspace({ model }: { readonly model: Model }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const flow = useReactFlow();
  const projection = model.projection;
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
            ? <OntologyGraph key={model.revision} projection={projection} selection={selection} select={({ iri }) => setChosen(iri)} />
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

function App() {
  const { snapshot, refresh, refreshing } = useModel();
  return (
    <div className="app-shell">
      <header className="app-header">
        <Brand />
        {snapshot.state === "ready" && <div className="project-name"><Folder size={16} /><span title={snapshot.model.project}>{snapshot.model.project}</span></div>}
        <div className="header-actions">
          <span className="read-only"><LockKeyhole size={13} />Read only</span>
          <Button variant="outline" size="sm" className="refresh" aria-label="Refresh model" title="Refresh model" onClick={() => void refresh()} disabled={refreshing}>
            <RefreshCw className={refreshing ? "refreshing" : ""} /><span>Refresh</span>
          </Button>
        </div>
      </header>
      {snapshot.state === "ready"
        ? <ReactFlowProvider><ModelWorkspace model={snapshot.model} /></ReactFlowProvider>
        : <main className="load-state" aria-live="polite">
          {snapshot.state === "loading"
            ? <div className="load-message"><Network /><h1>Loading model…</h1></div>
            : <div className="load-message"><FileWarning /><h1>Model unavailable</h1><p>{snapshot.message}</p><code>{snapshot.code}</code><Button variant="outline" size="sm" onClick={() => void refresh()} disabled={refreshing}><RefreshCw />Retry read</Button></div>}
        </main>}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
