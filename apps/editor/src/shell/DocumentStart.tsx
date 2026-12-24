import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip.tsx";
import { useTranslation } from "react-i18next";
import { i18n } from "../i18n.ts";
import { useSyncExternalStore, type ReactNode } from "react";
import { BookOpen, Folder, FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { splitDocumentPath } from "./document-path.ts";
import { NO_USER, type DesktopUserStore } from "./desktop-user.ts";
import { useUserMark } from "./user-mark.ts";
import { UserButton } from "./UserButton.tsx";

type DocumentStartProps = {
  user?: DesktopUserStore;
  settingsDisabled: boolean;
  onUserSettings(returnFocus: HTMLElement): void;
  recovery?: ReactNode;
  /** Folders opened in this browser, newest first. */
  recent: string[];
  /** A writable sample the Host offers, opened only when the user asks. */
  sample?: string;
  busy: boolean;
  onNewDocument(returnFocus: HTMLElement): void;
  onOpenFolder(returnFocus: HTMLElement): void;
  onOpenRecent(folder: string): void;
  onOpenSample(sample: string): void;
};

/** The start sits on the canvas, separate from a document's paper (#298). */
export function DocumentStart({ user: store = NO_USER, settingsDisabled, onUserSettings, recovery, recent, sample, busy, onNewDocument, onOpenFolder, onOpenRecent, onOpenSample }: DocumentStartProps) {
  useTranslation();
  const { user } = useSyncExternalStore(store.subscribe, store.get, store.get);
  const mark = useUserMark();
  const name = user?.name;
  return (
    <section className="document-start" aria-labelledby="document-start-title" data-testid="document-start">
      <div className="document-start-head">
        <div className="document-start-greeting">
          {name && mark !== "person" ? <UserButton user={user} letters={user.initials?.[mark]} settingsDisabled={settingsDisabled} onSettings={onUserSettings} /> : null}
          <h1 id="document-start-title" className="document-start-title">
            {name && mark !== "person" ? i18n.t("Welcome, {{name}}", { name }) : i18n.t("Start a document")}
          </h1>
        </div>
        <div className="document-start-actions">
          <Button size="sm" disabled={busy} onClick={event => onNewDocument(event.currentTarget)}>{i18n.t("New document…")}</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={event => onOpenFolder(event.currentTarget)}>
            <FolderOpen aria-hidden="true" />{i18n.t("Open folder…")}</Button>
        </div>
      </div>
      {recovery}
      {recent.length > 0 ? (
        <section className="document-start-section" aria-labelledby="document-start-recent">
          <h2 id="document-start-recent" className="document-start-label">{i18n.t("Recent folders")}</h2>
          <ul className="document-start-recent">
            {recent.map(folder => (
              <li key={folder}>
                <button type="button" className="document-start-folder" title={folder} disabled={busy} onClick={() => onOpenRecent(folder)}>
                  <Folder aria-hidden="true" />
                  <span className="document-start-folder-name">{splitDocumentPath(folder.replace(/[\\/]+$/, "")).name || folder}</span>
                  <span className="document-start-folder-path">{folder}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {sample ? (
        <section className="document-start-section" aria-labelledby="document-start-sample">
          <h2 id="document-start-sample" className="document-start-label">{i18n.t("Sample")}</h2>
          <p className="document-start-text">{i18n.t("A converter control design note you can edit.")}</p>
          <div className="document-start-actions">
            <Tooltip>
              <TooltipTrigger render={<Button size="sm" variant="outline" disabled={busy} onClick={() => onOpenSample(sample)} />}>
                <BookOpen aria-hidden="true" />{i18n.t("Open sample document")}
              </TooltipTrigger>
              <TooltipContent>{i18n.t(window.litzioDesktop ? "This is a writable sample copy. Changes are kept after restarting Desktop. A new sample folder is created only when the app version changes." : "This is a writable sample copy. Changes are reset the next time the app starts.")}</TooltipContent>
            </Tooltip>
          </div>
        </section>
      ) : null}
    </section>
  );
}
