import type { FolderEntry } from "../../shared/document-protocol.ts";
import { isHtmlPreviewFile } from "../../shared/html-preview.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import type { TabPlacement } from "../document-tabs.ts";
import { i18n } from "../i18n.ts";
import { usePluginSources } from "../plugin-source-registry.ts";
import type { ViewScreen } from "../views/view-api.ts";
import { defaultViewFileActions, viewFileActions, type ViewFileAction } from "../views/view-file-actions.ts";
import type { HostClient } from "../host-client.ts";
import { viewFileActionIcon } from "../views/view-screen-icon.ts";
import { useRef, useState } from "react";
import { FilePreviewDialog, type CsvFailure } from "./FilePreviewDialog.tsx";

export function opensFileTab({ kind, path }: FolderEntry): boolean {
  return kind === "document" || /\.pdf$/i.test(path) || isHtmlPreviewFile(path);
}

export function defaultFilePluginActions(screens: readonly ViewScreen[], entry: FolderEntry) {
  if (entry.kind === "folder" || opensFileTab(entry)) return [];
  return defaultViewFileActions(screens, entry.path, entry.kind === "image" ? 2 : 1);
}

export type OpenExplorerFile = (entry: FolderEntry, root: string, returnFocus: HTMLElement | null, placement?: TabPlacement) => void;
export type FileOpenDialog = {
  entry: FolderEntry;
  root: string;
  returnFocus: HTMLElement | null;
} & ({
  kind: "preview";
  csvFailure?: CsvFailure;
  pending?: { client: HostClient; roots: string[]; placement?: TabPlacement; linkClient?: HostClient };
} | { kind: "plugin"; client: HostClient; placement?: TabPlacement });

export function FileOpenDialogs({ dialog, screens, disabled, onOpenPluginFile, onBrowseOfficialPlugins, onClose }: {
  dialog: FileOpenDialog;
  screens: readonly ViewScreen[];
  disabled: boolean;
  onOpenPluginFile(choice: ViewFileAction): Promise<boolean>;
  onBrowseOfficialPlugins?(): void;
  onClose(): void;
}) {
  const { entry, root, returnFocus } = dialog;
  const focus = useRef(returnFocus);
  const [opening, setOpening] = useState(false);
  const unsupported = dialog.kind === "preview" && !dialog.pending && entry.kind !== "image" && !viewFileActions(screens, entry.path).length;
  const { sources } = usePluginSources(unsupported && !!onBrowseOfficialPlugins);
  const canBrowse = unsupported && sources?.some(source => source.official);
  if (dialog.kind === "preview") return <FilePreviewDialog key={entry.path} entry={entry} root={root}
    returnFocus={focus} onClose={onClose} loading={!!dialog.pending} csvFailure={dialog.csvFailure} browseDisabled={disabled}
    onBrowseOfficialPlugins={canBrowse ? onBrowseOfficialPlugins : undefined} />;

  const choices = defaultFilePluginActions(screens, entry);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent finalFocus={() => focus.current ?? false}>
      <DialogHeader>
        <DialogTitle>{i18n.t("Choose a plugin to open this file")}</DialogTitle>
        <DialogDescription className="break-all">{entry.name}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-2">
        {choices.map(choice => {
          const Icon = viewFileActionIcon(choice.action.icon);
          return <Button key={choice.key} variant="outline" className="h-auto min-h-[var(--size-control)] justify-start whitespace-normal text-left" disabled={disabled || opening}
            onClick={async () => {
              setOpening(true);
              if (!await onOpenPluginFile(choice)) { setOpening(false); return; }
              focus.current = null;
              onClose();
            }}>
            <Icon aria-hidden="true" />{`${choice.screen.title} · ${choice.action.label}`}
          </Button>;
        })}
        {!choices.length ? <p role="status">{i18n.t("Unavailable")}</p> : null}
      </div>
      <Button variant="ghost" className="justify-self-end" onClick={onClose}>{i18n.t("Cancel")}</Button>
    </DialogContent>
  </Dialog>;
}
