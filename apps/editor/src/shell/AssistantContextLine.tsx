import { useTranslation } from "react-i18next";
import { Status } from "@/components/ui/status.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip.tsx";
import { i18n } from "../i18n.ts";

/**
 * The line under an Assistant view's frame: the document a message carries (`documentPath`, the value sent with it),
 * whether the Assistant reads only its saved version, and how many folders it can use.
 */
export function AssistantContextLine({ documentPath, folders, documentDirty }: { documentPath: string; folders: string[]; documentDirty: boolean }) {
  useTranslation();
  return <div className="assistant-context type-helper" title={[documentPath, ...folders].filter(Boolean).join("\n")}>

    <span className="assistant-context-file"><span>{documentPath.split(/[\\/]/).at(-1) || i18n.t("No file opened")}</span>
      {documentPath && documentDirty ? <Tooltip><TooltipTrigger render={<span tabIndex={0} role="status" aria-label={`${i18n.t("Saved version")}: ${i18n.t("The assistant reads the saved file. Unsaved changes are not included.")}`} />}>
        <Status variant="plain" tone="warning" label={i18n.t("Saved version")} />
      </TooltipTrigger><TooltipContent><span><span className="break-all">{documentPath}</span><br />{i18n.t("The assistant reads the saved file. Unsaved changes are not included.")}</span></TooltipContent></Tooltip> : null}</span><span>{i18n.t("Opened folders: {{count}}", { count: folders.length })}</span>
  </div>;
}
