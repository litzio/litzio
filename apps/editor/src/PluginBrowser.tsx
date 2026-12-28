import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ArrowLeft, RefreshCw, Search } from "lucide-react";
import { Button } from "./components/ui/button.tsx";
import { Input } from "./components/ui/input.tsx";
import { EmptyState } from "./components/ui/screen-parts.tsx";
import { Status } from "./components/ui/status.tsx";
import { useNotifications } from "./components/ui/notification-center.tsx";
import { CopyButton } from "./components/CopyButton.tsx";
import { PluginHeading } from "./PluginHeading.tsx";
import { PluginGuide, PluginIntroduction, usePluginAbout, type PluginNavigation } from "./PluginAbout.tsx";
import { PluginApplySteps } from "./PluginApplySteps.tsx";
import { useHostClient } from "./host-context.tsx";
import { i18n } from "./i18n.ts";
import { newPluginObservationId, type Plugin, type usePlugins } from "./plugin-state.ts";
import { compatibilityHint, pluginSourceError, sourceError, usePluginCatalog, type Entry, type Source, type usePluginSources } from "./plugin-source-registry.ts";

type Item = { id: string; name: string; description?: string; extensions?: string[]; entry?: Entry; installed?: Plugin };
type Props = Pick<ReturnType<typeof usePlugins>, "plugins" | "change" | "applyProgress"> & {
  registry: ReturnType<typeof usePluginSources>; source?: Source; active: boolean; busy: boolean; navigation: PluginNavigation;
  toolbar: ReactNode; empty: ReactNode;
  controls(plugin: Plugin): ReactNode;
  toggle(plugin: Plugin): ReactNode;
  enable(plugin: Plugin): ReactNode;
  settings(current?: Plugin): ReactNode;
  footer(plugin: Plugin): ReactNode;
  onSelectionChange(): void;
  setBusy(value: boolean): void;
};

export function PluginBrowser({ registry, source, active, plugins, change, applyProgress, navigation, busy, setBusy,
  toolbar, empty, controls, toggle, enable, settings, footer, onSelectionChange }: Props) {
  const client = useHostClient();
  const [revision, reload] = useState(0);
  const { catalog } = usePluginCatalog(registry, active, source?.sourceId, revision);
  const [query, filter] = useState("");
  const { destination } = navigation;
  const [lastDestination, rememberDestination] = useState(destination);
  const requested = destination?.tab === "installed" ? destination.id : undefined;
  const [selected, pick] = useState(requested);
  const [detail, showDetail] = useState(!!requested);
  const [fresh, setFresh] = useState<string>();
  const [attempt, setAttempt] = useState<{ id: string; requestId: string }>();
  const [failures, setFailures] = useState(new Map<string, string>());
  const [confirm, setConfirm] = useState<{ entry: Entry; replaceId?: string }>();
  const install = useRef<HTMLButtonElement>(null);
  const pane = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const [tab, setTab] = useState(source?.sourceId);
  if (tab !== source?.sourceId || destination !== lastDestination) {
    const id = destination !== lastDestination ? requested : undefined;
    rememberDestination(destination);
    setTab(source?.sourceId);
    pick(id); filter(""); showDetail(!!id); setFresh(undefined); setConfirm(undefined);
  }
  const items: Item[] = source ? (catalog.entries ?? []).map(entry => ({
    ...entry, entry, installed: plugins.find(p => p.source?.kind === "catalog" && (p.source.sourceId === source.sourceId || p.catalogSha256 === entry.sha256) && p.id === entry.id),
  })) : plugins.map(p => ({ ...p, name: p.name ?? p.id, installed: p }));
  const search = query.trim().toLowerCase().replace(/^\./, "");
  const visible = items.filter(item => [item.name, item.description, ...item.extensions ?? []].some(text => text?.toLowerCase().includes(search)))
    .sort((a, b) => a.name.localeCompare(b.name, i18n.language));
  const current = visible.find(item => item.id === selected) ?? visible[0];
  const { entry, installed } = current ?? {};
  const other = entry && !installed ? plugins.find(p => p.id === entry.id) : undefined;
  const updating = entry && installed && entry.sha256 !== installed.catalogSha256;
  const target = installed ? !installed.artifactChanged && installed.installationId ? { id: installed.id, installationId: installed.installationId } : undefined
    : entry && source ? { id: entry.id, source: source.sourceId, sha256: entry.sha256 } : undefined;
  const { key, about, feedback } = usePluginAbout(active ? target : undefined);
  const [previousId, rememberId] = useState<string>();
  const [missing, setMissing] = useState(false);
  if (previousId !== installed?.id) {
    if (previousId && !busy && !plugins.some(plugin => plugin.id === previousId)) setMissing(true);
    rememberId(installed?.id);
  }
  const missingMessage = i18n.t("The selected plugin is no longer available.");
  useNotifications(missing ? [{ id: "plugin-list:" + missingMessage, severity: "error", message: missingMessage }] : []);
  useLayoutEffect(() => {
    pane.current?.scrollTo(0, 0);
    setConfirm(undefined); onSelectionChange();
  }, [current?.id, source?.sourceId, fresh, active, destination]);
  useLayoutEffect(() => {
    const items = list.current;
    if (!items || !active) return;
    const reveal = () => items.querySelector('[data-current="true"]')?.scrollIntoView({ block: "nearest" });
    reveal();
    // A hidden task has no box. Restoring it at the same size must preserve a manually scrolled list.
    let width = items.clientWidth, height = items.clientHeight;
    const observer = new ResizeObserver(() => {
      if (!items.clientWidth || !items.clientHeight || width === items.clientWidth && height === items.clientHeight) return;
      width = items.clientWidth;
      height = items.clientHeight;
      reveal();
    });
    observer.observe(items);
    return () => observer.disconnect();
  }, [current?.id, active, detail]);
  useLayoutEffect(() => {
    if (detail && back.current?.offsetWidth) back.current.focus();
  }, [detail, current?.id]);
  const select = (id: string, enter: boolean) => {
    if (current?.id !== id) setFresh(undefined);
    setMissing(false); pick(id); showDetail(enter);
  };
  const navigate = (event: KeyboardEvent, typing = false) => {
    if (event.nativeEvent.isComposing || !current) return;
    if (event.key === "Enter" && typing) {
      event.preventDefault(); select(current.id, true); return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const index = visible.indexOf(current) + (event.key === "ArrowDown" ? 1 : -1);
    const next = visible[index];
    if (!next) return;
    select(next.id, false);
    if (!typing) list.current?.querySelectorAll<HTMLButtonElement>(".plugin-pick")[index]?.focus();
  };
  const apply = async (entry: Entry) => {
    if (!source || busy) return;
    const { id, sha256 } = entry;
    const requestId = newPluginObservationId();
    setConfirm(undefined); setBusy(true); setAttempt({ id, requestId });
    setFailures(previous => { const next = new Map(previous); next.delete(id); return next; });
    try {
      if (installed) await change("update", { id }, requestId);
      else {
        await change("install", { id, source: source.sourceId, sha256, ...(other ? { replace: true } : {}) }, requestId);
        setFresh(id);
      }
    } catch (error) {
      setFailures(previous => new Map(previous).set(id, sourceError(error)));
    } finally { setBusy(false); setAttempt(undefined); }
  };
  const heading = (item: Item) => <PluginHeading client={client} plugin={item.id} name={item.name}
    icon={item.entry?.icon ?? item.installed?.iconName} digest={item.entry ? undefined : item.installed?.iconDigest} />;
  const sourceState = (entry: Entry, plugin?: Plugin, applyingOnly = false) => {
    const local = attempt?.id === entry.id ? attempt : undefined;
    const progress = applyProgress.find(p => p.sourceId === source?.sourceId && p.target === entry.id &&
      ["install", "update", "reload"].includes(p.action) && (!local || p.requestId === local.requestId));
    const failure = failures.get(entry.id);
    if (progress && (progress.error || progress.finishedAt === undefined)) return <PluginApplySteps progress={progress} catalog
      errorText={progress.error ? failure || pluginSourceError(progress.code, progress.reason) : undefined} />;
    if (local) return <Status variant="plain" tone="progress" label={i18n.t("Applying…")} />;
    if (failure) return <div className="plugin-apply-error" role="alert">{failure}</div>;
    if (applyingOnly) return null;
    if (!entry.compatible) return <Status variant="plain" tone="warning" label={i18n.t("Unavailable on this PC")} />;
    if (!plugin) return plugins.some(p => p.id === entry.id) ? <Status variant="plain" tone="neutral" label={i18n.t("Differs from source")} /> : null;
    if (plugin.artifactChanged) return <Status variant="plain" tone="error" label={i18n.t("Plugin error")} />;
    if (plugin.catalogSha256 !== entry.sha256) return <Status variant="plain" tone="warning" label={i18n.t("Source update available")} />;
    return <Status variant="plain" tone={plugin.enabled ? "ok" : "neutral"} label={i18n.t(plugin.enabled ? "Installed" : "Off")} />;
  };
  const location = source && <div className="plugin-source-location type-helper">
    <span className="plugin-source-address">{source.name && source.name + " · "}{i18n.t(/^https?:/i.test(source.path) ? "Web source" : "Folder source")} · {source.path}</span>
    <CopyButton text={source.path} label={i18n.t("Copy source address")} iconOnly />
  </div>;
  const version = installed?.artifactChanged ? undefined : updating ? entry.version : installed?.version ?? entry?.version;
  const asking = entry && confirm?.entry === entry && confirm.replaceId === other?.registrationId;
  const cancel = () => { flushSync(() => setConfirm(undefined)); install.current?.focus(); };
  const guide = current && <PluginGuide usage={about?.usage} installed={installed} navigation={navigation} fresh={fresh === current.id}
    enable={installed && enable(installed)} />;
  return <div className="plugin-browser" data-detail={detail && !!current}>
    <section className="plugin-list" aria-label={i18n.t("Plugins")}>
      {(!source && !plugins.length) ? empty : <>
        <div className="plugin-search">
          <Search aria-hidden="true" />
          <Input type="search" aria-label={i18n.t("Find plugins")} placeholder={i18n.t("Name, description, extension")}
            value={query} onChange={event => { filter(event.target.value); showDetail(false); setFresh(undefined); }} onKeyDown={event => navigate(event, true)} />
          <span className="type-helper">{i18n.t("{{count}} plugins found", { count: visible.length })}</span>
          {source && <Button variant="ghost" size="icon-sm" aria-label={i18n.t("Refresh list")} title={i18n.t("Refresh list")}
            disabled={busy} onClick={() => reload(n => n + 1)}><RefreshCw /></Button>}
        </div>
        {!source && toolbar}
        <div ref={list} className="plugin-items">
          {source && catalog.problem ? <p role="alert">{catalog.problem}</p> : source && !catalog.entries ? <Status variant="plain" tone="progress" label={i18n.t("Loading")} />
            : !visible.length && <EmptyState title={i18n.t(query ? "No plugins match the filter" : "This source has no plugins")} />}
          {!current && location}
          {visible.map(item => <section key={item.id} className="plugin-item" aria-label={item.name} data-current={item === current}>
            <Button variant="ghost" className="plugin-pick" aria-label={item.name} aria-current={item === current} title={item.description}
              tabIndex={item === current ? 0 : -1} onKeyDown={event => navigate(event)} onClick={() => select(item.id, true)}>
              <span className="type-item-name">{heading(item)}</span>
              {item.description && <span className="type-helper">{item.description}</span>}
            </Button>
            {item.entry ? <div className="plugin-tag">{sourceState(item.entry, item.installed)}</div> :
              item.installed && toggle(item.installed)}
            {!item.entry && item.installed && controls(item.installed)}
          </section>)}
        </div>
      </>}
    </section>
    <article ref={pane} onFocus={() => showDetail(true)} className="plugin-pane type-body" aria-label={current?.name} hidden={!current}>
      <Button ref={back} variant="ghost" size="sm" className="plugin-back" onClick={() => {
        flushSync(() => showDetail(false)); list.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus();
      }}><ArrowLeft />{i18n.t("Back to list")}</Button>
      {current && <>
        <div className="plugin-title">
          <h3 className="type-section-title">{heading(current)}</h3>
          {!installed?.artifactChanged && <span className="type-helper">{version ? i18n.t("Version {{version}}", { version }) : i18n.t("No version")}</span>}
          {entry?.compatible && (!installed || updating) && !asking && <Button ref={install} size="sm" variant={updating ? "outline" : "default"} disabled={busy}
            aria-label={i18n.t(updating ? "Update {{name}}" : other ? "Get {{name}} from this source" : "Install {{name}}", { name: entry.name })}
            onClick={() => updating ? void apply(entry) : setConfirm({ entry, replaceId: other?.registrationId })}>{i18n.t(updating ? "Update" : other ? "Get from this source" : "Install")}</Button>}
          {entry && installed && toggle(installed)}
        </div>
        <p>{about?.intro?.summary ?? current.description}</p>
        {entry && <div className="plugin-detail-progress">{sourceState(entry, installed, true)}</div>}
        {entry && !entry.compatible && <p role="status">{compatibilityHint(entry)}</p>}
        {(other || entry && installed?.source?.kind === "catalog" && installed.source.sourceId !== source?.sourceId) && <p>{i18n.t("Installed from another source.")}</p>}
        {asking && <section className="plugin-confirm" aria-label={i18n.t("Confirm installation")} onKeyDown={event => {
          if (event.key === "Escape") { event.stopPropagation(); cancel(); }
        }}>
          <h4 className="type-item-name">{i18n.t(other ? "Trust and get from this source?" : "Trust and install {{name}}?", { name: entry.name })}</h4>
          {other && <p>{i18n.t("This replaces {{name}} on this PC with the copy from this source. Settings and data are kept, and future updates come from this source.", { name: other.name ?? other.id })}</p>}
          <p>{i18n.t("This plugin runs with the Host OS permissions. Updates will not ask for trust again.")}</p>
          <div className="settings-actions"><Button autoFocus variant="outline" size="sm" onClick={cancel}>{i18n.t("Cancel")}</Button>
            <Button size="sm" disabled={busy} onClick={() => void apply(entry)}>{i18n.t(other ? "Get from this source" : "Trust and install")}</Button></div>
        </section>}
        {installed && guide}
      </>}
      {settings(installed)}
      {feedback}
      {about?.intro && <PluginIntroduction key={key} intro={about.intro} />}
      {!installed && guide}
      {installed && footer(installed)}
      {current && location}
    </article>
  </div>;
}
