import { ReadingDialog } from "./ReadingDialog.tsx";
import { i18n } from "../i18n.ts";
import { Button } from "../components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../components/ui/dialog.tsx";
import type { CsvFailure } from "../shell/FilePreviewDialog.tsx";
import { FolderDialog } from "../shell/FolderDialog.tsx";
import { browseHostFolder } from "../shell/folder-requests.ts";
import { splitDocumentPath } from "../shell/document-path.ts";
import { fileActionMatchDepth } from "../../shared/plugin-file-actions.ts";
import { useRef, useState } from "react";
import { getHostClient, sameHostAddress, type HostClient } from "../host-client.ts";
import type { TabPlacement } from "../document-tabs.ts";
import type { ViewTab } from "../views/view-page.ts";
import { inspect as seriesInfo, QueryError, readers, memory, type Preview, type Reader } from "./api.ts";
import { problem as seriesProblem } from "./useSeries.ts";

export function useOpenSeries({ roots, disabled, blocked, latestViewTabs, activate, create, fail }: {
  roots: string[];
  disabled: boolean;
  /** Whether the file is being deleted, asked again when the inspection answers. */
  blocked(path: string): boolean;
  latestViewTabs: React.RefObject<ViewTab[]>;
  activate(id: string, placement?: TabPlacement): void;
  create(client: HostClient, root: string, path: string, initial: Awaited<ReturnType<typeof seriesInfo>>, existing?: string): string;
  fail(message: string): void;
}) {

  const [dialog, show] = useState<React.ReactNode>();
  const pending = useRef(0);
  function invalidateOpenSeries() { pending.current++; }
  async function openSeries(path: string, root: string, client: HostClient, placement?: TabPlacement,
    fallback?: ((failure?: CsvFailure) => void) | "tabsOnly", mode: "default" | "menu" | "settings" | "change" = "default") {
    if (disabled || client !== getHostClient()) return;
    if (blocked(path)) return fail(i18n.t("Wait for the current file operation to finish."));
    const ticket = ++pending.current;
    const current = () => ticket === pending.current && client === getHostClient();
    const existing = latestViewTabs.current.find(tab => tab.series?.path === path && sameHostAddress(tab.client, client));
    const source = { path, client };
    const file = splitDocumentPath(path);
    const csv = /\.csv$/i.test(path);
    const cancel = () => show(undefined);
    const dismiss = () => { invalidateOpenSeries(); cancel(); };
    if (existing && mode === "default") return activate(existing.id, placement);

    function commit(initial: Awaited<ReturnType<typeof seriesInfo>>) {
      if (!current() || existing && !latestViewTabs.current.some(tab => tab.id === existing.id && tab.series?.path === path)) return;
      cancel();
      if (blocked(path)) return fail(i18n.t("Wait for the current file operation to finish."));
      activate(create(client, root, path, initial, existing?.id), placement);
    }

    function settings(preview: Preview) {
      if (!current()) return;
      show(<ReadingDialog source={source} preview={preview} message="" close={cancel}
        open={(next, reading, preset) => commit({ ...next, reading, preset })} />);
    }

    function offer(choices: Reader[], failure?: CsvFailure) {
      show(<Dialog open onOpenChange={open => { if (!open) dismiss(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{i18n.t("Choose a reader")}</DialogTitle>
            <DialogDescription className="break-all">{file.name}</DialogDescription>
            {failure && <p className="break-keep [overflow-wrap:anywhere]">{failure.message}</p>}
          </DialogHeader>
          <div className="grid min-w-0 gap-2 overflow-auto">
            {csv && mode === "menu" && <Button variant="outline" className="justify-start" onClick={() => read()}>CSV</Button>}
            {choices.map(reader => <Button key={reader.operation} variant="outline"
              className="h-auto min-h-[var(--size-control)] justify-start text-left whitespace-normal [overflow-wrap:anywhere]"
              onClick={() => choose(reader)}>{reader.title} · {reader.pluginName}</Button>)}
            {failure?.openSettings && <Button variant="outline" className="justify-start"
              onClick={failure.openSettings}>{i18n.t("Reading settings")}</Button>}
          </div>
          <Button variant="ghost" className="justify-self-end" onClick={dismiss}>{i18n.t("Cancel")}</Button>
        </DialogContent>
      </Dialog>);
    }

    async function read(reader?: Reader, definition?: string) {
      cancel();
      try {
        const initial = await seriesInfo({ ...source, reader: reader?.operation, definition }, mode === "settings");
        if (!current()) return;
        if ("preview" in initial && mode !== "default") {
          settings(initial);
        } else commit(reader ? { ...initial, readerTitle: reader.title } : initial);
      } catch (error) {
        if (!current()) return;
        if (reader || !csv || fallback === undefined || !(error instanceof QueryError) || !["csv", "time"].includes(error.code)) {
          return fail(seriesProblem(error));
        }
        if (fallback === "tabsOnly") return;
        // Detection includes its candidates. Conversion failures need a preview of the header.
        const [choices, result] = await Promise.all([
          readers(source), error.details ?? seriesInfo(source, true).catch(() => undefined),
        ]);
        if (!current()) return;
        const preview = result && "preview" in result ? result : undefined;
        const noHeader = preview?.candidates.length === 0;
        const openSettings = preview?.candidates.length ? () => settings(preview) : undefined;
        if (choices.length) {
          const message = noHeader
            ? i18n.t("Cannot read this file as a regular CSV because no row with column names was found. Choose a reader for this file.")
            : i18n.t("Cannot read as a regular CSV. {{reason}} Choose a reader for this file.", { reason: seriesProblem(error) });
          offer(choices, { message, openSettings });
        } else {
          const message = noHeader
            ? i18n.t("Cannot read this file as a regular CSV because no row with column names was found. You may need a plugin that can read this format.")
            : i18n.t("Cannot read as a regular CSV. {{reason}}", { reason: seriesProblem(error) });
          fallback({ message, openSettings });
        }
      }
    }

    async function choose(reader: Reader) {
      cancel();
      const extension = reader.definitionExtension;
      if (!extension) return read(reader);
      try {
        const saved = await memory({ ...source, reader: reader.operation }, "get");
        if (!current()) return;
        if (saved.definition && mode !== "change") return read(reader);
        if (csv && fallback === "tabsOnly") return;
        const selected = saved.definition ?? saved.candidate;
        const directory = selected ? splitDocumentPath(selected).directory : file.directory;
        const reason = saved.reason === "reader-changed" ? i18n.t("Reader changed") :
          saved.reason === "source-changed" ? i18n.t("Log changed") :
          saved.reason ? i18n.t("Definition changed or unavailable") : "";
        show(<FolderDialog open client={client} choose="file" selectOnly browseOnly extensions={[extension]}
          title={[i18n.t("Choose definition file"), file.name, reason].filter(Boolean).join(" · ")}
          initialFile={selected} initialPath={directory}
          places={async () => roots.map(path => ({ kind: "root" as const, name: splitDocumentPath(path).name, path }))}
          browse={async (path, client) => {
            const listing = await browseHostFolder(path, "all", client);
            return { ...listing, entries: listing.entries.filter(e => e.kind === "folder" ||
              fileActionMatchDepth({ extensions: [extension] }, e.path)) };
          }}
          onOpen={async path => { void read(reader, path); return ""; }} onClose={cancel} />);
      } catch (error) { if (current()) { cancel(); fail(seriesProblem(error)); } }
    }

    if (mode === "settings") return read();
    try {
      const rememberedOnly = csv && mode === "default";
      const all = await readers(source, rememberedOnly);
      if (!current()) return;
      if (mode === "change") {
        const initial = existing?.series?.initial;
        const reader = all.find(r => initial && "groups" in initial && r.operation === initial.reader);
        if (reader) return choose(reader);
        return fail(i18n.t("Check the reader and input files."));
      }
      if (!all.length) {
        if (csv) return await read();
        if (fallback !== "tabsOnly") fallback?.();
        return;
      }
      const depth = Math.max(...all.map(r => r.depth));
      const choices = mode === "menu" ? all : all.filter(r => r.depth === depth);
      if ((!csv || rememberedOnly) && choices.length === 1) return choose(choices[0]);
      if (rememberedOnly && fallback === "tabsOnly") return;
      offer(choices);
    } catch (error) { if (current()) fail(seriesProblem(error)); }
  }
  return { openSeries, invalidateOpenSeries, dialog };
}
