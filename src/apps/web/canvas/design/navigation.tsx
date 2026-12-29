import { createContext, useContext, useMemo, useState } from "react";
import { useReactFlow, type Viewport } from "@xyflow/react";
import { ArrowLeft, ChevronRight, Network, Radio, Route } from "lucide-react";
import type { Model } from "../model-client";
import { designMap, type Scope } from "./map";

interface Destination {
  readonly scope: Scope;
  readonly iri?: string | null;
}

interface Location extends Destination {
  readonly viewport?: Viewport;
  readonly step?: { readonly index: number; readonly revision: string };
}

export function useCanvasNavigation({ projection, impossibleIris }: Pick<Model, "projection"> & {
  readonly impossibleIris: ReadonlySet<string>;
}) {
  const map = useMemo(() => designMap({ projection }), [projection]);
  const flow = useReactFlow();
  const [history, setHistory] = useState<readonly Location[]>([]);
  const current = history.at(-1);
  const scope = map.resolve(current?.scope ?? { kind: "project" });
  const key = JSON.stringify(scope);
  const same = current && key === JSON.stringify(current.scope);
  const here = same ? current : { scope };
  function open({ scope: next, iri = null }: Destination) {
    if (key === JSON.stringify(next)) {
      select({ iri });
      return;
    }
    const source = flow.viewportInitialized ? { ...here, viewport: flow.getViewport() } : here;
    const previous = history.slice(-32, -1);
    const visited = previous.findLastIndex(item => JSON.stringify(item.scope) === JSON.stringify(next));
    if (visited >= 0 && !iri) setHistory(previous.slice(0, visited + 1));
    else setHistory([...previous, source, { scope: next, iri }]);
  }
  function select({ iri }: { readonly iri: string | null }) {
    setHistory([...history.slice(0, -1), { ...here, iri }]);
  }
  function selectStep(step: NonNullable<Location["step"]>) {
    setHistory([...history.slice(0, -1), { ...here, step }]);
  }
  function back() {
    setHistory(history.slice(0, -1));
  }
  return { scope, key, map, open, select, back, impossibleIris, canBack: history.length > 1,
    iri: here.iri ?? null, viewport: here.viewport, step: here.step, selectStep };
}

type Navigation = ReturnType<typeof useCanvasNavigation>;
export const CanvasNavigation = createContext<Navigation | null>(null);
export function useNavigation() {
  const value = useContext(CanvasNavigation);
  if (!value) throw new Error("Missing canvas navigation");
  return value;
}

export function Breadcrumbs() {
  const { scope, map, open, back, canBack, iri } = useNavigation();
  if (!map.contexts.length) return null;
  const behavior = map.behavior.inScope(scope);
  const first = behavior.published[0]?.event ?? behavior.incoming[0]?.event;
  const start = scope.kind === "event"
    ? behavior.published.find(flow => flow.event.iri === scope.eventIri)?.publishers[0]
    : behavior.commands[0];
  return (
    <nav className="design-nav" aria-label="Model navigation">
      {canBack && <button type="button" aria-label="Back to previous view" onClick={back}><ArrowLeft size={16} /></button>}
      <button type="button" aria-current={scope.kind === "project" ? "page" : undefined}
        onClick={() => open({ scope: { kind: "project" } })}>Contexts</button>
      {"context" in scope && <>
        <ChevronRight size={14} />
        <button type="button" aria-current={scope.kind === "context" ? "page" : undefined}
          onClick={() => open({ scope: { kind: "context", context: scope.context } })}>{scope.context}</button>
      </>}
      {scope.kind === "aggregate" && <>
        <ChevronRight size={14} />
        <button type="button" aria-current="page" onClick={() => open({ scope })}>{map.aggregate(scope)?.name}</button>
      </>}
      {scope.kind === "event" && <>
        <ChevronRight size={14} /><span aria-current="page">Domain events</span>
      </>}
      {scope.kind === "trace" && <><ChevronRight size={14} /><span aria-current="page">Scenario trace</span></>}
      {start && scope.kind !== "trace" && <button type="button" className="view-trace"
        onClick={() => open({ scope: { kind: "trace", commandIri: start.iri } })}><Route size={15} />Trace scenario</button>}
      {first && scope.kind !== "event" && scope.kind !== "trace" && <button type="button" className="view-events"
        onClick={() => open({ scope: { kind: "event", eventIri: first.iri } })}><Radio size={15} />Explore events</button>}
      {scope.kind === "ontology"
        ? <><ChevronRight size={14} /><span aria-current="page">Ontology</span></>
        : <button type="button" className="view-ontology" onClick={() => open({ scope: { kind: "ontology" }, iri })}>
          <Network size={15} />Full ontology</button>}
    </nav>
  );
}
