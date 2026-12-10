export const WORKFLOW_SPIKE_ROUTE = "/api/workflow-spike";

export type WorkflowRun = {
  id: string;
  source: string;
  trigger: "manual" | "folder";
  startedAt: number;
  steps: {
    name: string;
    status: "pending" | "running" | "waiting" | "succeeded" | "failed" | "rejected" | "interrupted";
    startedAt?: number;
    endedAt?: number;
    jobId?: string;
    operationReceipt?: string;
    statusReads?: number;
    path?: string;
    conversationId?: string;
    turnId?: string;
    blocked?: "permission" | "question";
    error?: string;
  }[];
};
