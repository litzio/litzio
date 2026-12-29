import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DaemonFailure, DesktopBridge } from "../../shared/desktop-bridge.ts";
import { Button } from "@/components/ui/button.tsx";
import { DangerConfirmation } from "@/components/ui/danger-confirmation.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Row } from "@/components/ui/row.tsx";
import { Status } from "@/components/ui/status.tsx";
import { connectDesktop } from "../desktop-connection.ts";
import { FieldError } from "../ui/primitives.tsx";

export type RecoveryProblem = { kind: DaemonFailure["kind"]; problem?: string; instance?: string };
export type RecoveryState = "startup" | "closed" | "requested" | RecoveryProblem;

// During a retry (undefined), keep the last displayed result. Success (null)
// consumes startup even if the first failure comes much later.
export function recoveryState(current: RecoveryState, result: RecoveryProblem | null | undefined, used: boolean): RecoveryState {
  if (result === null || (current === "startup" && used)) return "closed";
  if (current === "closed" || !result) return current;
  return result;
}

export function showCopyAdvice(failure: RecoveryProblem, hasUnsavedWork: () => boolean) {
  return !failure.instance && (failure.kind === "blocked" || failure.kind === "unconfirmed") && hasUnsavedWork();
}

// Native errors include Electron wrappers; unknown failures keep a neutral explanation.
function connectionMessage(problem = "") {
  if (/Cannot verify daemon|Invalid daemon lock/.test(problem)) return "The background service could not be safely identified or stopped. Check the logs before trying again.";
  if (problem.includes("Daemon no longer stalled")) return "The service responded or its status changed. Try reconnecting.";
  if (problem.includes("EADDRINUSE")) return "The background service port is in use. Check the running service before reconnecting.";
  if (/daemon records|Daemon records/.test(problem)) return "The startup records may still be in use. Try reconnecting later.";
  if (problem.includes("protocol mismatch")) return "The local daemon uses an incompatible protocol.";
  if (problem.includes("fetch failed") || problem.includes("not responding")) return "The local daemon is not responding or is incompatible.";
  if (problem.includes("Daemon startup")) return "The local daemon could not be started.";
  return "Cannot connect to the local daemon.";
}

export function DaemonRecoveryDialog({ desktop, failure, busy, hasUnsavedWork, close }: {
  desktop: DesktopBridge; failure: RecoveryProblem; busy: boolean; hasUnsavedWork(): boolean; close(): void;
}) {
  const { t } = useTranslation();
  const [confirm, setConfirm] = useState<string>();
  const [logError, setLogError] = useState(false);
  const [openingLog, setOpeningLog] = useState(false);
  const dismiss = useRef<HTMLButtonElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const force = useRef<HTMLButtonElement>(null);
  const { instance, problem } = failure;
  const step = instance ? "stalled" : failure.kind;
  const reason = step === "blocked" ? t("Another program is using {{product}}’s temporary files. Try again shortly. If the problem persists, restart your PC.")
    : step === "unconfirmed" ? t("We couldn’t confirm that the previous session ended, so no files were removed. Check again shortly. If the problem persists, restart your PC.")
    : step === "stalled" ? t("The {{product}} background service is running but isn’t responding. Force restart the service to continue.")
    : t(connectionMessage(problem));
  const waiting = <Status variant="plain" tone="neutral" label={t("Awaiting step")} />;
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="sm:max-w-lg" showCloseButton={false} initialFocus={instance ? dismiss : retry} aria-busy={busy || undefined}>
      <DialogHeader>
        <DialogTitle>{t("Cannot open or save documents")}</DialogTitle>
        <DialogDescription className="grid">
          <span className="row-start-1 col-start-1" style={{ visibility: busy ? "hidden" : "visible" }}>{reason}</span>
          <span className="row-start-1 col-start-1" style={{ visibility: busy ? "visible" : "hidden" }}>{t("Retrying. This window will close when the service connects.")}</span>
        </DialogDescription>
      </DialogHeader>
      {showCopyAdvice(failure, hasUnsavedWork) &&
        <p className="type-body m-0" style={{ visibility: busy ? "hidden" : "visible" }}>{t("You have unsaved work. Before restarting your PC, close this dialog and copy important content somewhere else, such as Notepad.")}</p>}
      {step !== "other" && <div className="daemon-recovery-steps">
        <Row kind="fact" label={t("Check previous session ended")}>
          {step === "blocked" ? <Status variant="plain" tone="ok" label={t("Confirmed")} />
            : busy ? <Status variant="plain" tone="progress" label={t("Checking…")} />
            : <Status variant="plain" tone="warning" label={instance ? t("Running, no response") : t("Not confirmed")} />}
        </Row>
        <Row kind="fact" label={t("Remove temporary files")}>
          {step !== "blocked" ? waiting : busy ? <Status variant="plain" tone="progress" label={t("Removing…")} />
            : <Status variant="plain" tone="error" label={t("Cleanup failed")} />}
        </Row>
        <Row kind="fact" label={t("Restart")}>{waiting}</Row>
      </div>}
      <details>
        <summary>{t("Details")}</summary>
        {problem && <p className="type-helper break-all">{problem.replace(/^(?:Error: )?Error invoking remote method '[^']+': /, "")}</p>}
        <Button variant="outline" size="sm" disabled={openingLog} focusableWhenDisabled aria-describedby={logError ? "daemon-log-error" : undefined} onClick={() => {
          setLogError(false);
          setOpeningLog(true);
          void desktop.openLogFolder().catch(() => setLogError(true)).finally(() => setOpeningLog(false));
        }}>{t("Open log folder")}</Button>
        <FieldError id="daemon-log-error" inline>{logError ? t("Could not open the log folder.") : ""}</FieldError>
      </details>
      <DialogFooter>
        <Button ref={dismiss} size="sm" variant="outline" onClick={close}>{t("Close")}</Button>
        {instance ? <Button ref={force} size="sm" variant="destructive" disabled={busy} onClick={() => setConfirm(instance)}>{t("Force restart")}</Button>
          : <Button ref={retry} size="sm" disabled={busy} focusableWhenDisabled onClick={() => void connectDesktop("manual")}>
            {step === "unconfirmed" ? t("Check again") : t("Retry")}
          </Button>}
      </DialogFooter>
      {confirm && confirm === instance && !busy && <DangerConfirmation
        title={t("Force restart the background service?")}
        description={t("Open documents keep your edits. Unsaved input in plugin screens will be lost. Ongoing assistant and plugin tasks will stop.")}
        action={t("Force restart")} pending={false} error="" returnFocus={force}
        onClose={() => setConfirm(undefined)}
        onConfirm={() => { setConfirm(undefined); void connectDesktop("manual", confirm); }} />}
    </DialogContent>
  </Dialog>;
}
