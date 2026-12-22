import { File, FileArchive, FileAudio, FileChartColumn, FileCode, FileSpreadsheet, FileText, FileType, Image as ImageIcon, NotebookText } from "lucide-react";
import type { FolderEntry } from "../../shared/document-protocol.ts";
import { isHtmlPreviewFile } from "../../shared/html-preview.ts";
import type { ViewScreen } from "../views/view-api.ts";
import { viewFileActionIcon } from "../views/view-screen-icon.ts";
import { defaultFilePluginActions } from "./FileOpenDialogs.tsx";

export const fileIcons = {
  document: NotebookText,
  pdf: FileType,
  word: FileText,
  spreadsheet: FileSpreadsheet,
  slides: FileChartColumn,
  audio: FileAudio,
  image: ImageIcon,
  code: FileCode,
  archive: FileArchive,
  other: File,
};

export function fileIconKind(entry: FolderEntry): keyof typeof fileIcons {
  if (entry.kind === "image") return "image";
  if (entry.kind === "file" && isHtmlPreviewFile(entry.path)) return "code";
  if (!entry.name.includes(".")) return "other";
  const extension = entry.name.slice(entry.name.lastIndexOf(".") + 1).toLowerCase();
  if (extension === "md") return "document";
  if (extension === "pdf") return "pdf";
  if (/^(docx?|odt|rtf)$/.test(extension)) return "word";
  if (/^(xlsx?|ods|csv|tsv)$/.test(extension)) return "spreadsheet";
  if (/^(pptx?|odp)$/.test(extension)) return "slides";
  if (/^(mp3|m4a|wav|ogg|flac|aac|opus)$/.test(extension)) return "audio";
  if (/^(css|scss|m?[jt]sx?|json|ya?ml|xml|py|rs|sh|ps1|sql)$/.test(extension)) return "code";
  if (/^(zip|7z|rar|tar|gz|bz2|xz)$/.test(extension)) return "archive";
  return "other";
}

/** The icon of the one plugin action that opens a file by default. Files with their own icon keep it. */
export function pluginFileIcon(entry: FolderEntry, screens: readonly ViewScreen[]) {
  if (fileIconKind(entry) !== "other") return undefined;
  const actions = defaultFilePluginActions(screens, entry);
  return actions.length === 1 ? viewFileActionIcon(actions[0]!.action.icon) : undefined;
}
