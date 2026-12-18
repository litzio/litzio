import { useId } from "react";
import { useTranslation } from "react-i18next";
import { DangerConfirmation } from "@/components/ui/danger-confirmation.tsx";
import { SelectControl } from "@/components/ui/settings.tsx";

/** One image rename or move's planned document rewrites and the folder they were looked for in, shown before any file changes. */
export type ImageRenameReviewState = {
  name: string; move: boolean; documents: string[]; folder: string; choices: string[]; complete: boolean; pending: boolean; error: string;
  returnFocus: HTMLElement | null; choose(folder: string): void; resolve(confirmed: boolean): void;
};

const folderName = (folder: string) => folder.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || folder;

export function ImageRenameReview({ review }: { review: ImageRenameReviewState }) {
  const { t } = useTranslation();
  const scopeId = useId();
  const prefix = review.folder.replace(/[\\/]$/, "");
  const shown = (path: string) => path.startsWith(prefix) && /^[\\/]/.test(path.slice(prefix.length)) ? path.slice(prefix.length + 1) : path;
  return <DangerConfirmation title={t("Update image references?")}
    description={review.move
      ? review.documents.length ? t("Moving “{{name}}” also updates these documents:", { name: review.name }) : t("Move “{{name}}”?", { name: review.name })
      : review.documents.length ? t("Renaming “{{name}}” also updates these documents:", { name: review.name }) : t("Rename “{{name}}”?", { name: review.name })}
    action={review.move ? t(review.documents.length ? "Move and update" : "Move") : t(review.documents.length ? "Rename and update" : "Rename")} pending={review.pending} error={review.error}
    returnFocus={() => review.returnFocus?.isConnected ? review.returnFocus : null}
    onConfirm={() => review.resolve(true)} onClose={() => review.resolve(false)}>
    {review.documents.length ? <ul className="max-h-[30vh] overflow-y-auto type-body [overflow-wrap:anywhere]" data-testid="image-rename-documents">
      {review.documents.map(path => <li key={path}>{shown(path)}</li>)}
    </ul> : null}
    <div className="flex items-center gap-2 type-body">
      <label className="shrink-0" htmlFor={scopeId}>{t("Check documents in")}</label>
      <SelectControl id={scopeId} compact data-testid="image-rename-folder" value={review.folder} disabled={review.pending}
        options={review.choices.map(folder => ({ value: folder, label: folderName(folder) }))} onValueChange={review.choose} />
    </div>
    <p className="type-body text-muted-foreground [overflow-wrap:anywhere]" data-testid="image-rename-scope">
      {review.move
        ? t("Documents outside {{folder}} and its subfolders keep the old path.", { folder: folderName(review.folder) })
        : t("Documents outside {{folder}} and its subfolders keep the old name.", { folder: folderName(review.folder) })}
      {review.complete ? null : <> {t("The check stopped early. Other documents may still use the old name.")}</>}
    </p>
  </DangerConfirmation>;
}
