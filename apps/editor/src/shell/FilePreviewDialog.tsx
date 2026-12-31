import { useHostClient } from "../host-context.tsx";
import { useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { i18n } from "../i18n.ts";
import type { FolderEntry } from "../../shared/document-protocol.ts";
import { Button } from "@/components/ui/button.tsx";
import { InPlaceStatus } from "../ui/primitives.tsx";
import { Status } from "@/components/ui/status.tsx";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";

/** Shared bounded Host preview. Key by entry path to retire both the image and its load state. */
export function FileImagePreview({ entry, root, quiet = false }: { entry: FolderEntry; root: string; quiet?: boolean }) {
  useTranslation();
  const client = useHostClient();
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  return <>
    {state !== "ready" && <InPlaceStatus className="h-[4lh] overflow-auto" tone={state === "error" ? "error" : "info"}
      {...(quiet && state === "error" ? { role: undefined } : {})}>
      {i18n.t(state === "loading" ? "Loading…" : "The image could not be previewed. It may be unavailable, damaged, unsupported, or larger than 10 MiB.")}
    </InPlaceStatus>}
    <img crossOrigin={client.crossOrigin} className="file-preview-image" hidden={state !== "ready"} alt={entry.name}
      src={client.url(`/api/file-preview?${new URLSearchParams({ root, path: entry.path })}`)}
      onLoad={() => setState("ready")} onError={() => setState("error")} />
  </>;
}

export type CsvFailure = { message: string; openSettings?(): void };

/** A transient view only: never enters document/tab, save, draft or image-choice state. */
export function FilePreviewDialog({ entry, root, returnFocus, onClose, onBrowseOfficialPlugins, browseDisabled, loading, csvFailure }: {
  entry: FolderEntry;
  root: string;
  returnFocus: RefObject<HTMLElement | null>;
  onClose(): void;
  onBrowseOfficialPlugins?(): void;
  browseDisabled: boolean;
  loading: boolean;
  csvFailure?: CsvFailure;
}) {
  useTranslation();
  const image = entry.kind === "image";
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="file-preview" finalFocus={returnFocus}>
        <DialogHeader>
          <DialogTitle className="pr-8 [overflow-wrap:anywhere]">{entry.name}</DialogTitle>
          <DialogDescription>{i18n.t(image ? "Read-only image preview" : "File information")}</DialogDescription>
        </DialogHeader>
        <p className="[overflow-wrap:anywhere] text-muted-foreground">{entry.path}</p>
        {image ? <FileImagePreview key={entry.path} entry={entry} root={root} /> :
          loading ? <span role="status"><Status tone="progress" variant="plain" label={i18n.t("Loading")} /></span> :
          csvFailure ? <p className="break-keep [overflow-wrap:anywhere]">{csvFailure.message}</p> :
          <p>{i18n.t("This file cannot be edited in {{product}}.")}</p>}
        {csvFailure?.openSettings || onBrowseOfficialPlugins ? <DialogFooter>
          {csvFailure?.openSettings && <Button size="sm" variant="outline" onClick={() => {
            onClose();
            csvFailure.openSettings?.();
          }}>{i18n.t("Reading settings")}</Button>}
          {onBrowseOfficialPlugins && <Button size="sm" variant="outline" disabled={browseDisabled} onClick={onBrowseOfficialPlugins}>
            {i18n.t("Browse official plugins")}
          </Button>}
        </DialogFooter> : null}
      </DialogContent>
    </Dialog>
  );
}
