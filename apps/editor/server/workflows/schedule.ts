import { WORKFLOW_WEEKDAYS, type WorkflowDefinition, type WorkflowScheduleTrigger } from "../../shared/workflows.ts";
import type { WorkflowScheduleState } from "./store.ts";

const SCHEDULE_POLL_MS = 5_000;
const MINUTE_MS = 60_000;
type ScheduledWorkflow = {
  definition: WorkflowDefinition;
  triggers: WorkflowScheduleTrigger[];
  state: WorkflowScheduleState;
  dirty: boolean;
};

export function scheduleTriggers(definition: WorkflowDefinition): WorkflowScheduleTrigger[] {
  return (definition.triggers ?? []).filter(trigger => trigger.kind !== "folder");
}

/** Find a recurrence in at most one week of local calendar dates. */
function dailyOccurrence(trigger: Extract<WorkflowScheduleTrigger, { kind: "daily" }>, at: number, direction: 1 | -1) {
  const [hour, minute] = trigger.time.split(":").map(Number) as [number, number];
  for (let offset = 0; offset <= 7; offset++) {
    const date = new Date(at);
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() + offset * direction);
    if (trigger.days && !trigger.days.includes(WORKFLOW_WEEKDAYS[date.getDay()]!)) continue;
    // Date uses the earlier instant in an overlap and advances by the gap for missing local times.
    const time = date.setHours(hour, minute, 0, 0);
    if (direction === 1 ? time > at : time <= at) return time;
  }
  return undefined;
}

function occurrence(trigger: WorkflowScheduleTrigger, enabledAt: number, at: number, direction: 1 | -1) {
  if (trigger.kind === "daily") return dailyOccurrence(trigger, at, direction);
  const interval = trigger.minutes * MINUTE_MS;
  const elapsedIntervals = Math.floor((at - enabledAt) / interval);
  return enabledAt + (elapsedIntervals + (direction === 1 ? 1 : 0)) * interval;
}

/** Coalesce elapsed schedule occurrences without replaying the backlog. */
export class WorkflowSchedule {
  private readonly workflows = new Map<string, ScheduledWorkflow>();
  private timer?: ReturnType<typeof setInterval>;

  constructor(private readonly now: () => number,
    private readonly save: (id: string, state: WorkflowScheduleState) => void,
    private readonly startOccurrence: (definition: WorkflowDefinition, occurrenceAt: number) => void,
    private readonly warn: (message: string) => void) {}

  restore(definition: WorkflowDefinition, state: WorkflowScheduleState) {
    this.workflows.set(definition.id, { definition, triggers: scheduleTriggers(definition), state, dirty: false });
  }

  forget(id: string) { this.workflows.delete(id); }

  nextRunAt(id: string): string | undefined {
    const workflow = this.workflows.get(id);
    if (!workflow) return undefined;
    const { enabledAt, lastHandledAt } = workflow.state;
    let next = Infinity;
    for (const trigger of workflow.triggers) {
      next = Math.min(next, occurrence(trigger, enabledAt, lastHandledAt, 1) ?? Infinity);
    }
    return Number.isFinite(next) ? new Date(next).toISOString() : undefined;
  }

  startPolling(interval = SCHEDULE_POLL_MS) {
    this.poll();
    this.timer = setInterval(() => this.poll(), interval);
    this.timer.unref();
  }

  poll() {
    const now = this.now();
    for (const workflow of this.workflows.values()) {
      if (workflow.dirty) {
        this.flush(workflow);
        continue;
      }
      const { enabledAt, lastHandledAt } = workflow.state;
      if (now <= lastHandledAt) continue;
      let latest = lastHandledAt;
      for (const trigger of workflow.triggers) {
        latest = Math.max(latest, occurrence(trigger, enabledAt, now, -1) ?? lastHandledAt);
      }
      if (latest === lastHandledAt) continue;
      try {
        this.startOccurrence(workflow.definition, latest);
      } catch (error) {
        this.warn(`Workflow ${workflow.definition.id} could not start on schedule: ${(error as Error).message}`);
        continue;
      }
      workflow.state = { enabledAt, lastHandledAt: latest };
      workflow.dirty = true;
      this.flush(workflow);
    }
  }

  private flush(workflow: ScheduledWorkflow) {
    if (!workflow.dirty) return;
    try {
      this.save(workflow.definition.id, workflow.state);
      workflow.dirty = false;
    } catch (error) {
      this.warn(`Workflow ${workflow.definition.id} schedule memory could not be saved: ${(error as Error).message}`);
    }
  }

  close() {
    clearInterval(this.timer);
    for (const workflow of this.workflows.values()) this.flush(workflow);
    this.workflows.clear();
  }
}
