import { useEffect, useRef, useState } from "react";
import { Check, Files, FolderTree, Menu, MousePointerClick, PanelLeft, Settings } from "lucide-react";
import { isEditorFile } from "../shared/text-files.ts";
import { Button } from "./components/ui/button.tsx";
import { Dialog, DialogContent, DialogTitle } from "./components/ui/dialog.tsx";
import { Status } from "./components/ui/status.tsx";
import { useHostClient } from "./host-context.tsx";
import { i18n } from "./i18n.ts";
import type { Plugin } from "./plugin-state.ts";
import { opensFileTab } from "./shell/FileOpenDialogs.tsx";
import { defaultViewFileActions } from "./views/view-file-actions.ts";
import type { ViewScreen } from "./views/view-api.ts";

export type PluginDestination = { id: string; name: string; sourceId?: string };
export type PluginNavigation = { destination?: PluginDestination; screens: ViewScreen[]; open(screen: ViewScreen): void };
type Intro = { summary: string; features: string[]; notes: string[]; images: { caption: string; mime: "image/png" | "image/jpeg" | "image/webp"; base64: string }[] };
type PluginAbout = {
  id: string;
  intro: Intro | null;
  usage: {
    screens: { title: string; primary: boolean }[];
    fileActions: { id: string; label: string; extensions: string[]; openByDefault: boolean }[];
    timeseriesReaders: { operation: string; title: string; extensions: string[]; definitionExtension?: string }[];
    settings: { title: string }[];
    secrets: { title: string; required: boolean }[];
  };
};
export type Target = { id: string; source?: string; sha256?: string; installationId?: string };

export const aboutKey = (target: Target) => JSON.stringify([target.id, target.source, target.sha256, target.installationId]);

// Detail and search share requests. Bind responses to immutable content, never to the current row.
export function usePluginAbout(targets: Target[], current?: Target) {
  const client = useHostClient();
  const pending = useRef(new Set<string>());
  const [cache, setCache] = useState(new Map<string, PluginAbout | null | "failed">());
  useEffect(() => {
    for (const target of targets) {
      const key = aboutKey(target);
      if (cache.has(key) || pending.current.has(key)) continue;
      pending.current.add(key);
      const { id, source, sha256, installationId } = target;
      void client.request("/api/plugins", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "about", id, source, sha256 }) }).then(async response => {
        const value = await response.json();
        if (!response.ok || value.receipt?.outcome !== "success" || value.id !== id ||
          (source ? value.sourceId !== source || value.sha256 !== sha256 : value.installationId !== installationId) ||
          (value.about !== null && value.about?.id !== id)) throw new Error("Invalid plugin information");
        return value.about as PluginAbout | null;
      }).then(about => setCache(previous => new Map(previous).set(key, about)),
        () => setCache(previous => new Map(previous).set(key, "failed")))
        .finally(() => pending.current.delete(key));
    }
  }, [client, targets, cache]);
  const key = current ? aboutKey(current) : "";
  const value = cache.get(key);
  const feedback = !current ? null : value === "failed"
    ? <div className="plugin-status"><Status variant="plain" tone="error" label={i18n.t("Could not load plugin information.")} />
      <Button size="sm" variant="outline" onClick={() => setCache(previous => {
        const next = new Map(previous); next.delete(key); return next;
      })}>{i18n.t("Retry")}</Button></div>
    : value === undefined ? <Status variant="plain" tone="progress" label={i18n.t("Loading")} /> : null;
  const keywords = (target?: Target) => {
    const result = target && cache.get(aboutKey(target));
    const intro = result && result !== "failed" && result.intro;
    return intro ? [intro.summary, ...intro.features, ...intro.notes, ...intro.images.map(image => image.caption)] : [];
  };
  return { key, about: value === "failed" ? undefined : value, feedback, keywords };
}

export function PluginIntroduction({ intro, version }: { intro: Intro; version?: string | null }) {
  const [index, select] = useState(0);
  const [zoom, setZoom] = useState(false);
  const shot = intro.images[index];
  const url = (image: Intro["images"][number]) => `data:${image.mime};base64,${image.base64}`;
  return <>
    <div className="plugin-media">
    {shot && <figure className="plugin-shots">
      <Button variant="ghost" aria-label={i18n.t("Enlarge {{caption}}", { caption: shot.caption })} onClick={() => setZoom(true)}>
        <img src={url(shot)} alt={shot.caption} />
      </Button>
      <figcaption className="type-helper">{shot.caption}</figcaption>
      {intro.images.length > 1 && <div className="settings-actions">{intro.images.map((image, i) =>
        <Button key={i} variant="ghost" aria-label={image.caption} aria-pressed={index === i} onClick={() => select(i)}>
          <img src={url(image)} alt="" />
        </Button>)}</div>}
      <Dialog open={zoom} onOpenChange={setZoom}>
        <DialogContent className="plugin-zoom">
          <Button variant="ghost" className="h-auto p-0" aria-label={i18n.t("Close")} onClick={() => setZoom(false)}><img src={url(shot)} alt={shot.caption} /></Button>
          <DialogTitle>{shot.caption}</DialogTitle>
        </DialogContent>
      </Dialog>
    </figure>}
    {version && <p className="type-helper">{i18n.t("About the new version {{version}}.", { version })}</p>}
    </div>
    <div className="plugin-intro">
      <h4 className="type-item-name">{i18n.t("What you can do")}</h4>
      <ul>{intro.features.map((line, i) => <li key={i}>{line}</li>)}</ul>
      {!!intro.notes.length && <><h4 className="type-item-name">{i18n.t("Things to know")}</h4>
        <ul>{intro.notes.map((line, i) => <li key={i}>{line}</li>)}</ul></>}
    </div>
  </>;
}

function fileKind(extension: string) {
  const path = "file" + extension;
  const kind = isEditorFile(path) ? "document" : /\.(png|jpe?g|gif|webp|svg)$/i.test(path) ? "image" : "file";
  return { path, image: kind === "image", builtIn: opensFileTab({ name: path, path, kind }) };
}

export function PluginGuide({ usage, installed, navigation, fresh }: {
  usage?: PluginAbout["usage"]; installed?: Plugin; navigation: PluginNavigation; fresh: boolean;
}) {
  const { screens } = navigation;
  const screen = installed && screens.find(item => item.plugin === installed.id && item.primary);
  const title = screen?.title ?? usage?.screens.find(item => item.primary)?.title;
  const missing = installed ? installed.secrets?.declarations.filter(s => s.required && !s.configured) ?? []
    : usage?.secrets.filter(s => s.required) ?? [];
  const fields = installed ? [
    ...Object.entries(installed.settingsSchema?.properties ?? {}).filter(([id]) => installed.settings?.[id] == null || installed.settings[id] === "")
      .map(([id, field]) => field.title ?? id),
    ...installed.secrets?.declarations.filter(s => !s.required && !s.configured).map(s => s.title) ?? [],
  ] : [...usage?.settings ?? [], ...usage?.secrets.filter(s => !s.required) ?? []].map(field => field.title);
  const off = installed && !installed.enabled && !installed.activation;
  const actions = usage?.fileActions ?? [];
  const readers = usage?.timeseriesReaders ?? [];
  const files = actions.length || readers.length;
  if (!usage && !installed || installed?.artifactChanged) return null;
  return <section className="plugin-guide" data-fresh={fresh}>
    <h4 className="type-item-name">{fresh ? <><Check />{i18n.t("Installed. Here’s how to get started.")}</> : i18n.t(off ? "How to use after turning it on" : "How to use")}</h4>
    <ul>
      {!!missing.length && <li><Settings /><span>{i18n.t(installed ? "Save {{fields}} before turning on the plugin."
        : "For a first install, register the plugin folder under Plugins → More, then save {{fields}} before turning it on.", { fields: missing.map(s => s.title).join(", ") })}</span></li>}
      {!!fields.length && <li><Settings /><span>{i18n.t(installed ? "First enter {{fields}} below." : "First enter {{fields}}.", { fields: fields.join(", ") })}</span></li>}
      {!!title && <li><PanelLeft /><span>{i18n.t("Select {{name}} on the left activity bar.", { name: title })}</span></li>}
      {usage && !usage.screens.length && !!files && <li><FolderTree /><span>{i18n.t("There is no separate screen. Open a file in the Litzio explorer.")}</span></li>}
      {!files && !title && usage && <li><Settings /><span>{i18n.t("This plugin has no separate screen or file actions.")}</span></li>}
      {actions.map(action => {
        const direct = action.extensions.filter(ext => {
          const { builtIn, image } = fileKind(ext);
          return action.openByDefault && !builtIn && (!image || ext.lastIndexOf(".") > 0);
        });
        return <FileGuide key={action.id} extensions={action.extensions} direct={direct} menu={action.label} />;
      })}
      {readers.map(reader => {
        const direct = reader.extensions.filter(ext => {
          const { builtIn, image, path } = fileKind(ext);
          return !builtIn && !image && !ext.endsWith(".csv") && !defaultViewFileActions(screens, path).length &&
            !actions.some(action => action.openByDefault && action.extensions.some(e => path.endsWith(e)));
        });
        return <FileGuide key={reader.operation} extensions={reader.extensions} direct={direct}
          menu={i18n.t("Time series viewer")} reader={reader.title} definition={reader.definitionExtension} />;
      })}
    </ul>
  </section>;
}

function FileGuide({ extensions, direct, menu, reader, definition }: { extensions: string[]; direct: string[]; menu: string; reader?: string; definition?: string }) {
  const csv = reader ? extensions.filter(ext => ext.endsWith(".csv")) : [];
  const choose = extensions.filter(ext => !direct.includes(ext) && !csv.includes(ext));
  return <>
    {!!direct.length && <li><MousePointerClick /><span>{i18n.t("Click a {{files}} file in the explorer.", { files: direct.join(" · ") })}</span></li>}
    {!!choose.length && <li><Menu /><span>{i18n.t("Right-click a {{files}} file in the explorer and choose {{menu}}.", { files: choose.join(" · "), menu })}</span></li>}
    {!!csv.length && <li><Menu /><span>{i18n.t("Right-click a {{files}} file in the explorer and choose {{menu}}.", { files: csv.join(" · "), menu: menu + " → " + reader })}</span></li>}
    {definition && <li><Files /><span>{i18n.t("When prompted, select the matching {{extension}} definition file.", { extension: definition })}</span></li>}
  </>;
}
