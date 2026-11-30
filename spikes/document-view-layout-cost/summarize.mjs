import { readFile } from "node:fs/promises";

for (const filename of process.argv.slice(2)) {
  const {traceEvents} = JSON.parse(await readFile(filename, "utf8"));
  const start = traceEvents.find(event => event.name === "layout-spike-start");
  const end = traceEvents.find(event => event.name === "layout-spike-end");
  if (!start || !end) throw new Error("Trace is missing its wheel interval.");
  const thread = traceEvents.filter(e => e.pid === start.pid && e.tid === start.tid);
  const interval = thread.filter(e => e.ts < end.ts && e.ts + (e.dur ?? 0) >= start.ts);
  const layouts = interval.filter(e => e.name === "Layout" && e.ph === "X" && e.ts >= start.ts);
  const tasks = interval.filter(e => e.name === "RunTask" && e.dur > 150_000);
  const calls = interval.filter(e => e.name === "FunctionCall");
  const forced = layouts.filter(e => calls.some(call => call.ts <= e.ts && call.ts + call.dur >= e.ts + e.dur));
  const wide = layouts.filter(e => e.args.beginData?.dirtyObjects >= 1000);
  const fontInvalidations = interval.filter(e => e.name === "LayoutInvalidationTracking" && e.args.data?.reason === "Fonts changed");
  const fontSchedules = interval.filter(e => e.name === "ScheduleStyleRecalculation"
    && e.args.data?.stackTrace?.some(frame => frame.functionName === "addNativeFontFace"));
  const details = layouts.toSorted((a, b) => b.dur - a.dur).slice(0, 8).map(e => {
    const {beginData, endData} = e.args;
    const owner = interval.filter(c => c.ph === "X" && c.ts <= e.ts && c.ts + c.dur >= e.ts + e.dur
      && ["FunctionCall", "EventDispatch", "FireAnimationFrame", "RunMicrotasks"].includes(c.name)).at(-1);
    const invalidations = interval.filter(i => i.name === "LayoutInvalidationTracking" && i.ts <= e.ts).slice(-4);
    return { ms: e.dur / 1000, dirty: beginData?.dirtyObjects, total: beginData?.totalObjects,
      partial: beginData?.partialLayout, roots: endData?.layoutRoots?.map(({nodeId, nodeName}) => [nodeId, nodeName]),
      owner: owner?.name, function: owner?.args?.data?.functionName, event: owner?.args?.data?.type,
      stack: (beginData?.stackTrace ?? e.args.data?.stackTrace)?.slice(0, 4).map(stackFrame),
      invalidations: invalidations.map(i => {
        const {reason, nodeName, stackTrace} = i.args.data ?? {};
        return {reason, nodeName, stack: stackTrace?.slice(0, 2).map(stackFrame)};
      }) };
  });
  const reasons = {};
  for (const e of interval.filter(e => e.name === "LayoutInvalidationTracking")) {
    const {reason, nodeName} = e.args.data ?? {};
    const key = JSON.stringify([reason, nodeName]);
    reasons[key] = (reasons[key] ?? 0) + 1;
  }
  console.log(JSON.stringify({
    layouts: layouts.length, layoutMs: sumMs(layouts), fontInvalidations: fontInvalidations.length,
    fontSchedules: fontSchedules.length,
    forced: forced.length, forcedMs: sumMs(forced), wide: wide.length, wideMs: sumMs(wide),
    dirtyObjects: layouts.reduce((sum, e) => sum + (e.args.beginData?.dirtyObjects ?? 0), 0),
    tasks150: tasks.length, tasksWithWideLayout: tasks.filter(task => layouts.some(e =>
      e.ts >= task.ts && e.ts < task.ts + task.dur && e.args.beginData?.dirtyObjects >= 1000)).length,
    details, reasons: Object.entries(reasons).toSorted((a,b) => b[1]-a[1]).slice(0,20),
  }));
}

function sumMs(events) {
  return Math.round(events.reduce((sum, e) => sum + e.dur, 0) / 1000);
}

function stackFrame({functionName, url, lineNumber, columnNumber}) {
  return {functionName, script: url?.split("/").at(-1), lineNumber, columnNumber};
}
