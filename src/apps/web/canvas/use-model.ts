import { useCallback, useEffect, useRef, useState } from "react";
import { fetchModel, type ModelResponse } from "./model-client";

type Snapshot = { readonly state: "loading" } | ModelResponse;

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
      const next = await fetchModel({ signal: request.signal });
      if (request.signal.aborted) return;
      setSnapshot(previous =>
        previous.state === "ready" && next.state === "ready" &&
        previous.model.revision === next.model.revision && previous.model.project === next.model.project &&
        previous.model.latestValidation?.checkId === next.model.latestValidation?.checkId
          ? previous : next);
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
