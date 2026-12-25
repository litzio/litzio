import { Status } from "@/components/ui/status.tsx";
import { Input } from "@/components/ui/input.tsx";
import { ASSISTANT, type AssistantSettings } from "../../shared/assistant.ts";
import type { useAssistantWindow } from "./useAssistantWindow.ts";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip.tsx";
import { Trans, useTranslation } from "react-i18next";
import { i18n } from "../i18n.ts";
import { useEffect, useRef, type MouseEvent, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowUp, BookOpen, FileText, Folder, FolderOpen, X } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { visibleRecentFolders } from "../preferences.ts";
import { type RecentDocument, readRecentDocuments, removeRecentDocument, subscribeRecentDocuments } from "../recent-documents.ts";
import { splitDocumentPath } from "./document-path.ts";
import { NO_USER, type DesktopUserStore } from "./desktop-user.ts";
import { useUserMark } from "./user-mark.ts";
import { UserButton } from "./UserButton.tsx";

type DocumentStartProps = {
  user?: DesktopUserStore;
  settingsDisabled: boolean;
  onUserSettings(returnFocus: HTMLElement): void;
  recovery?: ReactNode;
  assistant?: ReturnType<typeof useAssistantWindow>["start"];
  onConnectAI?(control: HTMLElement): void;
  /** Folders opened in this browser, newest first. */
  recent: string[];
  allowedRoots?: string[];
  onOpenDocument(path: string, resumeAt?: { section?: string }): void;
  /** A writable sample the Host offers, opened only when the user asks. */
  sample?: string;
  busy: boolean;
  onNewDocument(returnFocus: HTMLElement): void;
  onOpenFolder(returnFocus: HTMLElement): void;
  onOpenRecent(folder: string): void;
  onOpenSample(sample: string): void;
};

// Keep one stable snapshot per mounted start screen between history notifications.
function recentDocumentStore() {
  let entries = readRecentDocuments();
  return {
    get: () => entries,
    subscribe(notify: () => void) {
      const unsubscribe = subscribeRecentDocuments(() => {
        entries = readRecentDocuments();
        notify();
      });
      // React checks the snapshot again after subscribing.
      entries = readRecentDocuments();
      return unsubscribe;
    },
  };
}

async function removeFromStart(event: MouseEvent<HTMLButtonElement>, path: string, index: number) {
  const button = event.currentTarget;
  const start = button.closest(".document-start");
  const keyboard = event.detail === 0;
  await removeRecentDocument(path);
  if (!keyboard || !start) return;

  // Wait for the subscribed list to render. Don't steal focus after a delayed storage write.
  requestAnimationFrame(() => {
    if (button.isConnected || !start.isConnected || document.activeElement !== document.body) return;
    const remaining = start.querySelectorAll<HTMLButtonElement>(".recent-document-open");
    const target = remaining[index] ?? remaining[index - 1]
      ?? start.querySelector<HTMLButtonElement>('.document-start-folder, [aria-labelledby="document-start-sample"] button')
      ?? start.querySelector<HTMLButtonElement>(".document-start-actions button");
    target?.focus();
  });
}

function describe({ path, savedAt, openedAt }: RecentDocument) {
  const { name, directory } = splitDocumentPath(path);
  const folder = splitDocumentPath(directory.replace(/[\\/]+$/, "")).name || directory;
  const date = new Date(savedAt ?? openedAt ?? NaN);
  const time = Number.isFinite(date.getTime())
    ? date.toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" })
    : i18n.t("Unknown recording time");
  return { name, directory, folder, time };
}

function continueLabel({ section, sectionNumber }: RecentDocument) {
  const title = section && JSON.parse(section)[1] as string;
  const label = [sectionNumber, title].filter(Boolean).join(" ");
  if (!label) {
    const text = i18n.t("Open from the beginning");
    return { text, content: text };
  }
  return {
    text: i18n.t("Continue from {{section}}", { section: label }),
    // Keep the title as React text, outside the translation markup.
    content: <span className="flex min-w-0 whitespace-pre">
      <Trans i18nKey="Continue from {{section}}" values={{ section: "<target/>" }}
        components={{ target: <span className="truncate">{label}</span> }} />
    </span>,
  };
}

/** The start sits on the canvas, separate from a document's paper (#298). */
export function DocumentStart({ user: store = NO_USER, settingsDisabled, onUserSettings, recovery, assistant, onConnectAI, recent, allowedRoots, onOpenDocument, sample, busy, onNewDocument, onOpenFolder, onOpenRecent, onOpenSample }: DocumentStartProps) {
  useTranslation();
  const { user } = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [history] = useState(recentDocumentStore);
  const entries = useSyncExternalStore(history.subscribe, history.get, history.get);
  const visible = entries.filter(({ path }) => visibleRecentFolders([path], allowedRoots).length > 0);
  const latest = visible.filter(entry => entry.savedAt !== null).sort((a, b) => b.savedAt! - a.savedAt!)[0];
  const documents = visible.filter(entry => entry !== latest);
  const card = latest && describe(latest);
  const label = latest && continueLabel(latest);
  const removeButton = (path: string, index: number) => (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon-sm" className="recent-document-remove"
        aria-label={i18n.t("Remove from list")} aria-description={path} disabled={busy}
        onClick={event => void removeFromStart(event, path, index)} />}>
        <X aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent>{i18n.t("Remove from list")}</TooltipContent>
    </Tooltip>
  );
  const mark = useUserMark();
  const name = user?.name;
  return (
    <section className="document-start" aria-labelledby="document-start-title" data-testid="document-start">
      <div className="document-start-head">
        <div className="document-start-greeting">
          {name && mark !== "person" ? <UserButton user={user} letters={user.initials?.[mark]} settingsDisabled={settingsDisabled} onSettings={onUserSettings} /> : null}
          <h1 id="document-start-title" className="document-start-title">
            {name && mark !== "person"
              ? i18n.t(latest ? "Continue writing, {{name}}" : "Welcome, {{name}}", { name })
              : i18n.t(latest ? "Continue writing" : "Start a document")}
          </h1>
        </div>
        <div className="document-start-actions">
          <Button size="sm" disabled={busy} onClick={event => onNewDocument(event.currentTarget)}>{i18n.t("New document…")}</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={event => onOpenFolder(event.currentTarget)}>
            <FolderOpen aria-hidden="true" />{i18n.t("Open folder…")}</Button>
        </div>
      </div>
      {recovery}
      {assistant && <StartAssistant assistant={assistant} settingsDisabled={settingsDisabled} onConnectAI={onConnectAI} />}
      {latest && card && label ? (
        <section key={latest.path} className="document-start-section continue-document" aria-labelledby="continue-title">
          <FileText aria-hidden="true" />
          <div className="grid min-w-0 gap-1">
            <h2 id="continue-title" className="type-item-name truncate">{card.name}</h2>
            <span className="type-helper truncate">{card.folder}</span>
            <span className="type-helper">{i18n.t("Edited {{time}}", { time: card.time })}</span>
          </div>
          <Tooltip>
            <TooltipTrigger render={<Button className="recent-document-open min-w-0" aria-label={label.text} disabled={busy}
              onClick={() => onOpenDocument(latest.path, { section: latest.section })} />}>
              {label.content}
            </TooltipTrigger>
            <TooltipContent className="break-all"><span>{label.text}<br />{latest.path}</span></TooltipContent>
          </Tooltip>
          {removeButton(latest.path, 0)}
        </section>
      ) : null}
      {documents.length > 0 ? (
        <section className="document-start-section" aria-labelledby="recent-documents-title">
          <h2 id="recent-documents-title" className="document-start-label">{i18n.t(latest ? "Other recent documents" : "Recent documents")}</h2>
          <ul className="document-start-recent recent-documents">
            {documents.map(({ path, savedAt, openedAt }, index) => {
              const { name, directory, folder, time } = describe({ path, savedAt, openedAt });
              return (
                <li key={path}>
                  <Tooltip>
                    <TooltipTrigger render={<Button variant="ghost" className="recent-document-open" disabled={busy} onClick={() => onOpenDocument(path)} />}>
                      <FileText aria-hidden="true" />
                      <span className="grid min-w-0 grid-cols-1 gap-1 text-left">
                        <span className="type-item-name truncate">{name}</span>
                        <span className="type-helper flex gap-2">
                          <span className="max-w-1/2 shrink-0 truncate">{folder}</span>
                          <span className="truncate">{directory}</span>
                        </span>
                        <span className="type-helper">{i18n.t(savedAt !== null ? "Edited {{time}}" : "Opened {{time}}", { time })}</span>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent className="break-all">{path}</TooltipContent>
                  </Tooltip>
                  {removeButton(path, index + (latest ? 1 : 0))}
                </li>
              );
            })}
          </ul>
        </section>
      ) : !latest && recent.length > 0 ? (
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

function StartAssistant({ assistant, settingsDisabled, onConnectAI }: Pick<DocumentStartProps, "settingsDisabled" | "onConnectAI"> & {
  assistant: NonNullable<DocumentStartProps["assistant"]>;
}) {
  const { request, settingsRevision, starting, start } = assistant;
  const [connected, setConnected] = useState<boolean | "error">();
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let current = true;
    void request<AssistantSettings>(ASSISTANT.settingsRoute).then(settings => {
      if (current) setConnected(!!settings.provider);
    }, () => { if (current) setConnected("error"); });
    return () => { current = false; };
  }, [request, settingsRevision]);
  if (connected === undefined) return <div className="flex min-h-[var(--size-control)] items-center" role="status">
    <Status variant="plain" tone="progress" label={i18n.t("Loading…")} />
  </div>;
  const send = () => {
    if (text.trim() && !starting) start(text, input.current, () => setText(""));
  };
  const label = i18n.t("Ask the Assistant…");
  return <div className="flex min-h-[var(--size-control)] w-full items-center gap-2">
    {connected === true ? <>
      <Input ref={input} aria-label={label} placeholder={label} value={text} disabled={starting}
        onChange={event => setText(event.target.value)} onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.key !== "Enter" || event.shiftKey) return;
          event.preventDefault();
          if (!event.repeat) send();
        }} />
      {starting && <span role="status" className="shrink-0"><Status variant="plain" tone="progress" label={i18n.t("Sending…")} /></span>}
      <Tooltip>
        <TooltipTrigger render={<Button size="icon" aria-label={i18n.t("Send message")} disabled={starting || !text.trim()} onClick={send} />}>
          <ArrowUp />
        </TooltipTrigger>
        <TooltipContent>{i18n.t("Send message")}</TooltipContent>
      </Tooltip>
    </> : <>
      <span className="type-helper">{i18n.t(connected === "error" ? "Could not read Assistant settings." : "Connect AI to ask the Assistant here.")}</span>
      <Button variant="outline" size="sm" disabled={settingsDisabled} onClick={event => onConnectAI?.(event.currentTarget)}>{i18n.t(connected === "error" ? "Open Assistant settings" : "Connect AI…")}</Button>
    </>}
  </div>;
}
