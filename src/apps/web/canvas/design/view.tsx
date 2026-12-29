import { ArrowRight } from "lucide-react";
import { Inspector } from "../inspector";
import type { Model } from "../model-client";
import { DesignGraph } from "./graph";
import { EventCanvas } from "./event-canvas";
import { ScenarioView } from "./scenario-view";
import { roleIn } from "./map";
import { Breadcrumbs, useNavigation } from "./navigation";

export function DesignView({ model }: { readonly model: Model }) {
  const { scope, map, open, select, key, iri: selection } = useNavigation();
  if (scope.kind === "trace") return <ScenarioView key={key + model.revision} commandIri={scope.commandIri} model={model} />;
  const aggregate = scope.kind === "aggregate" ? map.aggregate(scope) : undefined;
  const context = scope.kind === "context" ? map.contexts.find(c => c.name === scope.context) : undefined;
  const member = selection && aggregate && roleIn({ aggregate, iri: selection }) ? selection : null;
  const flow = scope.kind === "event" ? map.behavior.flows.find(item => item.event.iri === scope.eventIri) : undefined;
  function inspect({ iri }: { readonly iri: string | null }) {
    if (iri === null || (aggregate && roleIn({ aggregate, iri }))) select({ iri });
    else open({ scope: { kind: "ontology" }, iri });
  }
  return (
    <>
      <section className="graph-workspace" aria-labelledby="graph-heading">
        <header className="workspace-heading">
          <Breadcrumbs />
          <h1 id="graph-heading">{flow?.event.name ?? aggregate?.name ?? context?.name ?? "Bounded contexts"}</h1>
        </header>
        {flow ? <EventCanvas key={key} flow={flow} /> : <>
          <div className="canvas"><DesignGraph key={key + model.revision} /></div>
          <div className="legend" aria-label="Design legend">
            <span><ArrowRight className="property-line" size={23} />References</span>
            <span>{aggregate ? "Select a type to inspect its definition" : "Select a heading to explore inside"}</span>
          </div>
        </>}
      </section>
      <Inspector model={model} selection={member} choose={inspect} inferences={undefined} />
    </>
  );
}
