import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DaemonFailure, DesktopBridge } from "../../shared/desktop-bridge.ts";
import { Button } from "@/components/ui/button.tsx";
import { DangerConfirmation } from "@/components/ui/danger-confirmation.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Row } from "@/components/ui/row.tsx";
import { Status } from "@/components/ui/status.tsx";
import { connectDesktop } from "../desktop-connection.ts";
import type { MessageKey } from "../i18n.ts";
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

// Keep the PC restart guidance and the copy reminder together in both languages.
export function connectionMessage({ kind, instance, problem = "" }: RecoveryProblem, hasUnsavedWork: () => boolean) {
  const restartPC = (key: MessageKey) => ({ key, showCopyAdvice: hasUnsavedWork() });
  if (instance) return { key: "The {{product}} background service is running but isn’t responding. Force restart the service to continue.", showCopyAdvice: false } as const;
  if (kind === "blocked") return restartPC("Another program is using {{product}}’s temporary files. Try again shortly. If the problem persists, restart your PC.");
  if (kind === "unconfirmed") return restartPC("We couldn’t confirm that the previous session ended, so no files were removed. Check again shortly. If the problem persists, restart your PC.");
  if (problem.includes("Daemon no longer stalled")) return { key: "The service responded or its status changed. Try reconnecting.", showCopyAdvice: false } as const;
  if (problem.includes("EADDRINUSE")) return restartPC("Another program is using a port that {{product}} needs. Try again shortly. If the problem persists, restart your PC.");
  if (problem.includes("protocol mismatch")) return restartPC("The running background service is incompatible with this version of the app. Restart your PC, then open {{product}}.");
  if (problem.includes("Daemon startup")) return restartPC("The background service could not be started. Try again. If the problem persists, restart your PC.");
  return restartPC("Could not connect to the background service. Try again shortly. If the problem persists, restart your PC.");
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
  const { key, showCopyAdvice } = connectionMessage(failure, hasUnsavedWork);
  const waiting = <Status variant="plain" tone="neutral" label={t("Awaiting step")} />;
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="sm:max-w-lg" showCloseButton={false} initialFocus={instance ? dismiss : retry} aria-busy={busy || undefined}>
      <DialogHeader>
        <DialogTitle>{t("Cannot open or save documents")}</DialogTitle>
        <DialogDescription className="grid">
          <span className="row-start-1 col-start-1" style={{ visibility: busy ? "hidden" : "visible" }}>{t(key)}</span>
          <span className="row-start-1 col-start-1" style={{ visibility: busy ? "visible" : "hidden" }}>{t("Retrying. This window will close when the service connects.")}</span>
        </DialogDescription>
      </DialogHeader>
      {showCopyAdvice &&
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
        <FieldError id="daemon-log-error" passive side="top">{logError ? t("Could not open the log folder.") : ""}</FieldError>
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
