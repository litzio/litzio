import { ScreenInvokeError, type ScreenDiagnostics } from "./screen-diagnostics.ts";
import * as ReactDOM from "react-dom";
import * as React from "react";
import { screenUI as ui } from "./screen-ui.ts";
import { i18n } from "../i18n.ts";
import { Status } from "../components/ui/status.tsx";
import { InPlaceStatus } from "../ui/primitives.tsx";
import type { HostClient } from "../host-client.ts";
import { isScreenDocumentPath, saveScreenDocument, type ScreenDocumentInput } from "./screen-document.ts";
import { DocumentViewScope } from "./screen-document-view.tsx";
import { preparePluginStorageValue, validatePluginStorageKey, type JsonValue, type PluginStorage, type ScreenConfirmInput, type ScreenFileOpen, type ScreenNotificationOpen, type ScreenOpenDocumentResult, type ScreenPickedPath, type ScreenPickPathInput } from "@litzio/plugin-sdk";
import { useScreenPathPicker } from "./screen-path-picker.tsx";
import { useScreenConfirmation } from "./screen-confirmation.tsx";
import { hostFilePath } from "./screen-path.ts";
import { createScreenChannel } from "./screen-channel.ts";
import type { ScreenChannel, ScreenFileRevision, ScreenLanguage, ScreenOpenScreen, ScreenSetCurrentFile, ScreenSetUnsaved } from "@litzio/plugin-sdk";
type ScreenProps = { React: typeof React; ui: typeof ui; invoke(operation: string, input?: unknown): Promise<unknown>;
  language: ScreenLanguage;
  storage: PluginStorage;
  channel: ScreenChannel;
  openScreen: ScreenOpenScreen;
  openAccountConnections?: import("@litzio/plugin-sdk").ScreenOpenAccountConnections;
  setCurrentFile: ScreenSetCurrentFile;
  currentFileRevision?: ScreenFileRevision;
  setUnsaved: ScreenSetUnsaved;
  fileOpen?: ScreenFileOpen;
  notificationOpen?: ScreenNotificationOpen;
  confirm(input: ScreenConfirmInput): Promise<boolean>;
  pickPath<Kind extends ScreenPickPathInput["kind"]>(input: ScreenPickPathInput & { kind: Kind }): Promise<ScreenPickedPath<Kind> | null>;
  openDocument(input: {path: string}): Promise<ScreenOpenDocumentResult>;
  saveDocument(input: ScreenDocumentInput): Promise<Awaited<ReturnType<typeof saveScreenDocument>> & {opening?: ScreenOpenDocumentResult}> };

function subscribeScreenLanguage(onChange: () => void) {
  i18n.on("languageChanged", onChange);
  return () => i18n.off("languageChanged", onChange);
}

function screenLanguage(): ScreenLanguage {
  return i18n.resolvedLanguage === "ko" ? "ko" : "en";
}

async function requestPlugin(client: HostClient, body: Record<string, unknown>, signal?: AbortSignal) {
  signal?.throwIfAborted(); client.assertCurrent();
  const response = await client.request("/api/plugins", { method: "POST", headers: { "Content-Type": "application/json" }, signal, body: JSON.stringify(body) });
  const reply = await response.json();
  if (!response.ok || reply.error || reply.receipt?.outcome !== "success") {
    const message = reply.message ?? reply.error ?? `HTTP ${response.status}`;
    const error = body.action === "screen-invoke" ? new ScreenInvokeError(message, reply.code) : new Error(message);
    throw Object.assign(error, { code: reply.code, errorKind: reply.errorKind, inputIssues: reply.inputIssues, receipt: reply.receipt });
  }
  return reply.result;
}

export class ScreenBoundary extends React.Component<{ children: React.ReactNode; onError?(error: unknown): void; resetKey?: string; closing?: boolean }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: unknown) { this.props.onError?.(error); }
  componentDidUpdate(previous: Readonly<{ resetKey?: string }>, previousState: Readonly<{ error?: Error }>) {
    if (previousState.error && this.state.error && this.props.resetKey && previous.resetKey !== this.props.resetKey) this.setState({ error: undefined });
  }
  render() { return this.state.error && this.props.closing ? null : this.state.error ? <InPlaceStatus tone="error"><pre style={{ whiteSpace: "pre-wrap" }}>{this.state.error.stack ?? this.state.error.message}</pre></InPlaceStatus> : this.props.children; }
}
export function ScreenLoading({ fileOpen }: { fileOpen?: ScreenFileOpen }) {
  const label = i18n.t("Loading");
  return <InPlaceStatus>{fileOpen ? <Status variant="plain" tone="progress" label={label} /> : label}</InPlaceStatus>;
}

export function PluginScreenCode({ diagnostics, code, codeRevision, owner, client, roots, fileOpen, notificationOpen, currentFileRevision, onOpen, onOpenScreen, onOpenAccountConnections, onCurrentFile, onUnsaved, newFileDirectory, onInitialDisplay }: {
  diagnostics: ScreenDiagnostics; code: string; codeRevision?: string; owner: string; client: HostClient; roots: string[]; fileOpen?: ScreenFileOpen; notificationOpen?: ScreenNotificationOpen;
  onOpenAccountConnections?: ScreenProps["openAccountConnections"];
  onOpen?(path: string, signal: AbortSignal): Promise<ScreenOpenDocumentResult>; onOpenScreen: ScreenOpenScreen; onCurrentFile?(path: string | null): void; newFileDirectory?: string;
  onUnsaved?(unsaved: boolean, lifetime: AbortSignal, options?: Parameters<ScreenSetUnsaved>[1]): void;
  onInitialDisplay?(): void;
  currentFileRevision?: ScreenFileRevision;
}) {
  const language = React.useSyncExternalStore(subscribeScreenLanguage, screenLanguage, screenLanguage);
  const lifetime = React.useRef<AbortController | null>(null);
  const latestOpen = React.useRef(onOpen); latestOpen.current = onOpen;
  const latestOpenScreen = React.useRef(onOpenScreen); latestOpenScreen.current = onOpenScreen;
  const latestAccount = React.useRef(onOpenAccountConnections); latestAccount.current = onOpenAccountConnections;
  const latestCurrentFile = React.useRef(onCurrentFile); latestCurrentFile.current = onCurrentFile;
  const latestUnsaved = React.useRef(onUnsaved); latestUnsaved.current = onUnsaved;
  const latestRoots = React.useRef(roots); latestRoots.current = roots;
  const { confirm, dialog: confirmation } = useScreenConfirmation(client, lifetime);
  const { pickPath, dialog } = useScreenPathPicker(client, roots, lifetime, newFileDirectory);
  const [loaded, setLoaded] = React.useState<Pick<ScreenProps, "channel" | "openAccountConnections" | "openScreen" | "setCurrentFile" | "setUnsaved"> & {
    Screen: React.ComponentType<ScreenProps>;
  }>();
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    if (loaded || error) {
      diagnostics.ready();
      onInitialDisplay?.();
    }
  }, [loaded, error, onInitialDisplay, diagnostics]);
  React.useLayoutEffect(() => {
    let disposed = false;
    const controller = new AbortController(); lifetime.current = controller;

    const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    diagnostics.listen(url, controller.signal);
    setLoaded(undefined); setError("");
    void import(/* @vite-ignore */ url).then(module => {
      const Component = module.default(React, ReactDOM);
      if (typeof Component !== "function") throw new Error("Screen entry must export a default React component");
      if (!disposed) setLoaded({
        Screen: Component,
        channel: createScreenChannel(owner, client, controller.signal, codeRevision),
        openAccountConnections: latestAccount.current && (options => {
          if (controller.signal.aborted) return;
          try { client.assertCurrent(); } catch { return; }
          latestAccount.current?.(options);
        }),
        openScreen: (id, options) => !controller.signal.aborted && latestOpenScreen.current(id, options),
        setCurrentFile: path => {
          if (controller.signal.aborted) return;
          if (path === null) { latestCurrentFile.current?.(null); return; }
          const file = hostFilePath(path);
          if (!file) throw new Error("Use an absolute file path on this screen's Host.");
          // Like a late call from an unmounted screen, a call through a replaced Host's client is ignored.
          try { client.assertCurrent(); } catch { return; }
          latestCurrentFile.current?.(file);
        },
        setUnsaved: (unsaved, options) => {
          if (!controller.signal.aborted) latestUnsaved.current?.(unsaved, controller.signal, options);
        },
      });
    }).catch(error => {
      if (disposed) return;
      diagnostics.record({ kind: "load", message: String(error?.message ?? error) });
      setError(String(error?.stack ?? error) || "Screen loading failed.");
    }).finally(() => URL.revokeObjectURL(url));
    return () => {
      disposed = true;
      controller.abort();
      latestUnsaved.current?.(false, controller.signal);
    };
  }, [code, codeRevision, client, owner, diagnostics]);
  const invoke = React.useCallback((operation: string, input: unknown = {}) => {
    const signal = lifetime.current?.signal;
    return diagnostics.invoke(operation, () => requestPlugin(client, {
      action: "screen-invoke", plugin: owner, operation: `${owner}.${operation}`, input,
    }, signal), signal);
  }, [client, owner, diagnostics]);
  const storage = React.useMemo<PluginStorage>(() => {
    const request = async (method: "get" | "set" | "delete", key: string, value?: JsonValue) => {
      validatePluginStorageKey(key);
      const body = { action: "screen-storage", plugin: owner, method, key,
        ...(method === "set" ? { value: preparePluginStorageValue(value) } : {}) };
      // Cleanup can write after the tab's read/invoke lifetime has ended.
      return requestPlugin(client, body, method === "get" ? lifetime.current?.signal : undefined);
    };
    return Object.freeze({
      get: (key: string) => request("get", key),
      async set(key: string, value: JsonValue) { await request("set", key, value); },
      async delete(key: string) { await request("delete", key); },
    });
  }, [client, owner]);
  const openDocument = React.useCallback(async ({path}: {path: string}): Promise<ScreenOpenDocumentResult> => {
    const signal = lifetime.current?.signal;
    try {
      signal?.throwIfAborted(); client.assertCurrent();
      if (!isScreenDocumentPath(path) || !/\.md$/i.test(path)) return {status:"refused",path,message:"Choose a .md document on this Host."};
      if (!latestOpen.current || !signal) return {status:"refused",path,message:"Document opening is unavailable."};
      return await latestOpen.current(path, signal);
    } catch (cause) {
      signal?.throwIfAborted();
      return {status:"refused",path,message:String((cause as Error).message ?? cause)};
    }
  }, [client]);
  const saveDocument = React.useCallback(async (input: ScreenDocumentInput) => {
    const signal = lifetime.current?.signal;
    const receipt = await saveScreenDocument(client, latestRoots.current, input, signal);
    if (!input.open) return receipt;
    // Once created, opening/cancellation cannot turn this receipt into a creation failure.
    let opening: ScreenOpenDocumentResult;
    try { signal?.throwIfAborted(); opening = await openDocument({path:receipt.path}); }
    catch (cause) { opening = {status:"refused",path:receipt.path,message:String((cause as Error).message ?? cause)}; }
    return {...receipt, opening};
  }, [client, openDocument]);
  return error ? <InPlaceStatus tone="error"><pre style={{ whiteSpace: "pre-wrap" }}>{error}</pre></InPlaceStatus> : loaded ? <DocumentViewScope.Provider value={{ client }}>
    <loaded.Screen React={React} ui={ui} language={language} invoke={invoke} storage={storage} saveDocument={saveDocument} confirm={confirm} pickPath={pickPath}
      openDocument={openDocument} fileOpen={fileOpen} notificationOpen={notificationOpen} channel={loaded.channel} currentFileRevision={currentFileRevision}
      openAccountConnections={loaded.openAccountConnections} openScreen={loaded.openScreen} setCurrentFile={loaded.setCurrentFile} setUnsaved={loaded.setUnsaved} />
    {dialog}{confirmation}
  </DocumentViewScope.Provider> : <ScreenLoading fileOpen={fileOpen} />;
}
