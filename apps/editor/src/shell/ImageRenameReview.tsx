import { useTranslation } from "react-i18next";
import { DangerConfirmation } from "@/components/ui/danger-confirmation.tsx";

/** One image rename's planned document rewrites, shown before any file changes. */
export type ImageRenameReviewState = {
  name: string; documents: string[]; folder: string; complete: boolean;
  returnFocus: HTMLElement | null; resolve(confirmed: boolean): void;
};

export function ImageRenameReview({ review }: { review: ImageRenameReviewState }) {
  const { t } = useTranslation();
  const prefix = review.folder.replace(/[\\/]$/, "");
  const shown = (path: string) => path.startsWith(prefix) && /^[\\/]/.test(path.slice(prefix.length)) ? path.slice(prefix.length + 1) : path;
  return <DangerConfirmation title={t("Update image references?")}
    description={review.documents.length ? t("Renaming “{{name}}” also updates these documents:", { name: review.name }) : t("Rename “{{name}}”?", { name: review.name })}
    action={t(review.documents.length ? "Rename and update" : "Rename")} pending={false} error=""
    returnFocus={() => review.returnFocus?.isConnected ? review.returnFocus : null}
    onConfirm={() => review.resolve(true)} onClose={() => review.resolve(false)}>
    {review.documents.length ? <ul className="max-h-[30vh] overflow-y-auto type-body [overflow-wrap:anywhere]" data-testid="image-rename-documents">
      {review.documents.map(path => <li key={path}>{shown(path)}</li>)}
    </ul> : null}
    <p className="type-body text-muted-foreground [overflow-wrap:anywhere]" data-testid="image-rename-scope">
      {t("Checked documents that can show this image in {{folder}}. Documents elsewhere keep the old name.", { folder: prefix.split(/[\\/]/).pop() || review.folder })}
      {review.complete ? null : <> {t("The check stopped early. Other documents may still use the old name.")}</>}
    </p>
  </DangerConfirmation>;
}
