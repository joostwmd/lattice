import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ReactFlowProvider } from "@xyflow/react";
import { FileWarning, Folder, LockKeyhole, Network, RefreshCw } from "lucide-react";
import { Button } from "./components/ui/button";
import { ModelWorkspace } from "./canvas/workspace";
import { useModel } from "./canvas/use-model";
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
