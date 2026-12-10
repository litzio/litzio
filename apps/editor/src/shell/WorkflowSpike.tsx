import { useEffect, useState } from "react";
import { WORKFLOW_SPIKE_ROUTE, type WorkflowRun } from "../../shared/workflow-spike.ts";
import { Button } from "../components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../components/ui/dialog.tsx";
import { NotificationSource } from "../components/ui/notification-center.tsx";
import { Status } from "../components/ui/status.tsx";
import { getHostClient } from "../host-client.ts";

const labels = {
  pending: "대기", running: "실행 중", waiting: "승인 대기", succeeded: "완료",
  failed: "실패", rejected: "거절", interrupted: "중단",
};

export function useWorkflowRuns(enabled: boolean) {
  const client = getHostClient();
  const [snapshot, setSnapshot] = useState<{ client: typeof client; runs: WorkflowRun[] }>();
  useEffect(() => {
    if (!enabled) return;
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const response = await client.request(WORKFLOW_SPIKE_ROUTE, { signal: stop.signal });
        if (response.status === 404) return;
        if (response.ok) {
          const runs: WorkflowRun[] = await response.json();
          if (!stop.signal.aborted) setSnapshot({ client, runs });
        }
      } catch { /* A disconnected Host can become reachable on the next poll. */ }
      if (!stop.signal.aborted) timer = setTimeout(refresh, 1500);
    };
    void refresh();
    return () => { stop.abort(); clearTimeout(timer); };
  }, [client, enabled]);
  return snapshot?.client === client && enabled ? snapshot : undefined;
}

export function WorkflowSpike({ snapshot, open, setOpen }: {
  snapshot: NonNullable<ReturnType<typeof useWorkflowRuns>>;
  open: boolean;
  setOpen(open: boolean): void;
}) {
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const { client, runs } = snapshot;
  const waiting = runs.filter(run => run.steps.some(step => step.status === "waiting"));
  async function decide(id: string, action: "approve" | "reject") {
    setBusy(id);
    setError(undefined);
    try {
      const response = await client.request(WORKFLOW_SPIKE_ROUTE, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action }),
      });
      if (!response.ok) throw new Error((await response.json()).error);
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(undefined); }
  }
  return <>
    <NotificationSource items={waiting.map(run => {
      const message = `업무 흐름 승인 대기 · ${run.source.split(/[\\/]/).at(-1)}`;
      return {
        id: `workflow-${run.id}`, severity: "warning", message,
        render: () => <><p>{message}</p><Button size="sm" variant="outline" onClick={() => setOpen(true)}>실행 목록 열기</Button></>,
      };
    })} />
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogTitle>업무 흐름 실행</DialogTitle>
        <DialogDescription>실행별 단계 상태와 승인</DialogDescription>
        {error && <p role="alert">{error}</p>}
        {runs.length === 0 ? <p>실행 기록 없음</p> :
          <ul className="max-h-[55vh] space-y-4 overflow-auto">
            {runs.map(run => <li key={run.id} className="space-y-1">
              <p className="break-all"><strong>{run.source.split(/[\\/]/).at(-1)}</strong> · {run.trigger === "manual" ? "수동" : "폴더"}</p>
              <ol className="space-y-1">
                {run.steps.map(step => <li key={step.name} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>{step.name}</span>
                  <Status variant="plain" tone={step.status === "waiting" || step.blocked ? "warning" : step.status === "succeeded" ? "ok" : step.status === "failed" ? "error" : "neutral"}
                    label={step.blocked === "permission" ? "비서 권한 승인 대기" : step.blocked === "question" ? "비서 질문 대기" : labels[step.status]} />
                  {step.status === "waiting" && <>
                    <Button variant="outline" size="sm" disabled={busy !== undefined} onClick={() => void decide(run.id, "approve")}>승인</Button>
                    <Button variant="ghost" size="sm" disabled={busy !== undefined} onClick={() => void decide(run.id, "reject")}>거절</Button>
                  </>}
                  {step.error && <span className="break-all">{step.error}</span>}
                </li>)}
              </ol>
            </li>)}
          </ul>}
      </DialogContent>
    </Dialog>
  </>;
}
