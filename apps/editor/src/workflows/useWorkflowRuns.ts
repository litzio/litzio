import { useEffect, useReducer, useRef, useState } from "react";
import type { WorkflowRunSummary } from "../../shared/workflows.ts";
import type { HostClient } from "../host-client.ts";
import type { UiMessage } from "../ui-message.ts";
import { changeWorkflow, readWorkflows, WorkflowRefusal, type WorkflowChange } from "./workflow-requests.ts";

const VISIBLE_POLL_INTERVAL = 2000;
const BACKGROUND_POLL_INTERVAL = 15000;

/** One window read serves the run list and its approval cards, even while the tab is closed. */
export function useWorkflowRuns(client: HostClient, enabled: boolean, visible: boolean) {
  const [snapshot, setSnapshot] = useState<{ client: HostClient; runs: WorkflowRunSummary[]; localDay: string }>();
  const [unavailable, setUnavailable] = useState(false);
  const [revision, refresh] = useReducer(value => value + 1, 0);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<{ id: number; message: UiMessage }>();
  const changing = useRef(false);
  const nextProblem = useRef(0);
  useEffect(() => {
    if (!enabled) { setSnapshot(undefined); return; }
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const { runs, observedAt } = await readWorkflows(client, { action: "runs" }, abort.signal);
        if (abort.signal.aborted) return;
        // Run timestamps and the reference instant share the Host clock; the calendar day is local to the browser.
        const localDay = new Date(observedAt).toDateString();
        setSnapshot(previous => previous?.client === client && previous.localDay === localDay &&
          JSON.stringify(previous.runs) === JSON.stringify(runs) ? previous : { client, runs, localDay });
        setUnavailable(false);
      } catch {
        if (!abort.signal.aborted) setUnavailable(true);
      } finally {
        if (!abort.signal.aborted) timer = setTimeout(poll, visible ? VISIBLE_POLL_INTERVAL : BACKGROUND_POLL_INTERVAL);
      }
    };
    void poll();
    return () => { clearTimeout(timer); abort.abort(); };
  }, [client, enabled, revision, visible]);

  // A submitted action can finish after its task tab has closed. The window still owns its feedback.
  async function perform(change: WorkflowChange, inForm = false): Promise<{ applied: boolean; issue?: UiMessage }> {
    if (changing.current || !enabled || unavailable) return { applied: false, issue: { key: "Workflow information is unavailable." } };
    changing.current = true;
    setPending(true);
    setProblem(undefined);
    try {
      await changeWorkflow(client, change);
      return { applied: true };
    } catch (cause) {
      if (cause instanceof WorkflowRefusal && cause.code === "approval_not_waiting") return { applied: false };
      const message = cause instanceof Error ? cause : String(cause);
      if (!inForm || !(cause instanceof WorkflowRefusal)) setProblem({ id: ++nextProblem.current, message });
      return { applied: false, issue: message };
    } finally {
      refresh();
      setPending(false);
      changing.current = false;
    }
  }

  const current = enabled && snapshot?.client === client ? snapshot : undefined;
  return {
    runs: current?.runs,
    localDay: current?.localDay,
    unavailable: !enabled || unavailable,
    revision,
    perform, pending, problem,
  };
}
