import { useEffect, useReducer, useRef, useState } from "react";
import type { WorkflowRunSummary } from "../../shared/workflows.ts";
import type { HostClient } from "../host-client.ts";
import type { UiMessage } from "../ui-message.ts";
import { changeWorkflow, readWorkflows, WorkflowRefusal, type WorkflowChange } from "./workflow-requests.ts";

export const VISIBLE_POLL_INTERVAL = 2000;
const BACKGROUND_POLL_INTERVAL = 15000;

/** One window read serves the run list and its approval cards, even while the tab is closed. */
export function useWorkflowRuns(client: HostClient, enabled: boolean, visible: boolean) {
  const [snapshot, setSnapshot] = useState<{ client: HostClient; runs: WorkflowRunSummary[] }>();
  const [unavailable, setUnavailable] = useState(false);
  const [revision, refresh] = useReducer(value => value + 1, 0);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<{ id: number; message: UiMessage }>();
  const [saveNotice, setSaveNotice] = useState<{ id: number; name: string }>();
  const [windowVisible, setWindowVisible] = useState(() => document.visibilityState === "visible");
  useEffect(() => {
    const update = () => setWindowVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  const changing = useRef(false);
  const nextProblem = useRef(0);
  useEffect(() => {
    if (!enabled) { setSnapshot(undefined); return; }
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const { runs } = await readWorkflows(client, { action: "runs" }, abort.signal);
        if (abort.signal.aborted) return;
        setSnapshot(previous => previous?.client === client && JSON.stringify(previous.runs) === JSON.stringify(runs)
          ? previous : { client, runs });
        setUnavailable(false);
      } catch {
        if (!abort.signal.aborted) setUnavailable(true);
      } finally {
        if (!abort.signal.aborted) timer = setTimeout(poll, visible && windowVisible ? VISIBLE_POLL_INTERVAL : BACKGROUND_POLL_INTERVAL);
      }
    };
    if (windowVisible) void poll();
    else timer = setTimeout(poll, BACKGROUND_POLL_INTERVAL);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [client, enabled, revision, visible, windowVisible]);

  // A submitted action can finish after its task tab has closed. The window still owns its feedback.
  async function perform(change: WorkflowChange, inForm = false): Promise<{ applied: boolean; runId?: string; issue?: UiMessage }> {
    if (changing.current || !enabled || unavailable) return { applied: false, issue: { key: "Workflow information is unavailable." } };
    changing.current = true;
    setPending(true);
    setProblem(undefined);
    try {
      const { run } = await changeWorkflow(client, change);
      return { applied: true, runId: run?.id };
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

  return {
    runs: enabled && snapshot?.client === client ? snapshot.runs : undefined,
    unavailable: !enabled || unavailable,
    revision, windowVisible,
    perform, pending, problem, saveNotice,
    noteAutomaticStartDisabled(name: string) {
      setSaveNotice(previous => ({ id: (previous?.id ?? 0) + 1, name }));
    },
  };
}
