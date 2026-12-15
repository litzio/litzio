import ComparisonInfo from "./ComparisonInfo.tsx";
import type { HostClient } from "../host-client.ts";
import { useCallback, useRef, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { DocumentFileResponse, RecoveryPreviewResponse, SaveRequest } from "../../shared/document-protocol.ts";
import { SaveContentError } from "../../shared/save-error.ts";
import { SaveDisplayError } from "../save-error.ts";
import type { TiptapJSON } from "../tiptap-document.ts";
import { i18n } from "../i18n.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { visualBlockWarning } from "./VisualCompare.tsx";
import SourceCompare, { type Comparison } from "./SourceCompare.tsx";

export type SaveComparison = { client: HostClient; path: string; revision: string; initialView?: "source"; request?: SaveRequest; submitted?: TiptapJSON; failure?: Error; text?: string; bibliography?: DocumentFileResponse["bibliography"] };

export default function SaveCompare({ comparison, returnFocus, onClose }: {
  comparison: SaveComparison; returnFocus: RefObject<HTMLElement | null>; onClose(): void;
}) {
  useTranslation();
  const closeButton = useRef<HTMLButtonElement>(null);
  const load = useCallback(async (signal: AbortSignal): Promise<Comparison> => {
    const response = await comparison.client.request(`/api/document-source?recovery=1`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: comparison.path, save: comparison.request }), signal,
    });
    const result: RecoveryPreviewResponse = await response.json();
    if (!response.ok || result.disk === undefined) throw new Error(result.error ?? `HTTP ${response.status}`);
    if (comparison.text === undefined && !comparison.failure && result.markdown === undefined && !result.error) throw new Error("The Host did not return a Save preview.");
    const failure = comparison.failure ?? (result.error ? new SaveDisplayError([
      new SaveContentError(result.error, result.failure?.target, result.failure),
    ], comparison.submitted, comparison.request) : undefined);
    return { before: result.disk?.source ?? "", after: comparison.text ?? result.markdown ?? "", failure,
      changed: Boolean(result.disk && result.disk.revision !== comparison.revision), missing: result.disk === null };
  }, [comparison]);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="recovery-prompt-comparing" initialFocus={closeButton} finalFocus={returnFocus} data-testid="save-comparison">
      <DialogHeader>
        <DialogTitle>{i18n.t("Changes before saving")}</DialogTitle>
        <DialogDescription render={<div />} className="grid gap-3 [overflow-wrap:anywhere]">
          <div className="flex items-center gap-2"><p className="min-w-0 flex-1">{comparison.path}</p>
            <ComparisonInfo />
          </div>
        </DialogDescription>
      </DialogHeader>
      <SourceCompare load={load} initialView={comparison.initialView} visual={{ client: comparison.client, path: comparison.path, bibliography: comparison.bibliography, unsupported: comparison.text !== undefined ? i18n.t("Text sessions use Source comparison.") : comparison.request ? visualBlockWarning(comparison.submitted) : undefined }} />
      <DialogFooter><Button ref={closeButton} variant="outline" size="sm" onClick={onClose}>{i18n.t("Close")}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
