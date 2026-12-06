import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import type { ReadOntologyView } from "../../application/use-cases/read-ontology/contract.js";

export interface Model extends ReadOntologyView {
  readonly schemaVersion: 1;
  readonly project: string;
}

const modelSchema = z.object({
  schemaVersion: z.literal(1),
  project: z.string(),
  revision: z.string(),
  projection: z.object({
    classes: z.array(z.string()),
    subclassEdges: z.array(z.object({ child: z.string(), parent: z.string() })),
    disjointPairs: z.array(z.tuple([z.string(), z.string()])),
  }),
  coverageWarnings: z.array(z.string()),
  validation: z.literal("not-run"),
}) satisfies z.ZodType<Model>;

const failureSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

type Snapshot =
  | { readonly state: "loading" }
  | { readonly state: "error"; readonly code: string; readonly message: string }
  | { readonly state: "ready"; readonly model: Model };

export function useModel() {
  const [snapshot, setSnapshot] = useState<Snapshot>({ state: "loading" });
  const [refreshing, setRefreshing] = useState(false);
  const controller = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setRefreshing(true);
    try {
      const response = await fetch("/api/model", {
        cache: "no-store",
        credentials: "omit",
        signal: request.signal,
      });
      const json: unknown = await response.json();
      if (request.signal.aborted) return;
      if (!response.ok) {
        const failure = failureSchema.safeParse(json);
        setSnapshot({
          state: "error",
          code: failure.success ? failure.data.error.code : `HTTP_${response.status}`,
          message: failure.success ? failure.data.error.message : "The server could not read this model.",
        });
        return;
      }
      const parsed = modelSchema.safeParse(json);
      if (!parsed.success) {
        setSnapshot({ state: "error", code: "INVALID_RESPONSE", message: "The server returned an unrecognized model format." });
        return;
      }
      const model = parsed.data;
      setSnapshot(previous =>
        previous.state === "ready" && previous.model.revision === model.revision &&
        previous.model.project === model.project ? previous : { state: "ready", model });
    } catch {
      if (!request.signal.aborted) {
        setSnapshot({ state: "error", code: "CONNECTION_FAILED", message: "Check that the local Lattice server is running." });
      }
    } finally {
      if (controller.current === request) {
        controller.current = null;
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden && !controller.current) void refresh();
    }, 3_000);
    return () => {
      window.clearInterval(timer);
      controller.current?.abort();
      controller.current = null;
    };
  }, [refresh]);

  return { snapshot, refreshing, refresh };
}

export function iriLabel({ iri }: { readonly iri: string }) {
  const end = iri.split(/[#/:]/).at(-1);
  return end || iri;
}
