import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Files, FolderTree, Menu, MousePointerClick, PanelLeft, Settings } from "lucide-react";
import { overviewImageFile, parseOverview } from "../shared/plugin-overview.ts";
import { isEditorFile } from "../shared/text-files.ts";
import { Button } from "./components/ui/button.tsx";
import { Dialog, DialogContent, DialogTitle } from "./components/ui/dialog.tsx";
import { Status } from "./components/ui/status.tsx";
import { useHostClient } from "./host-context.tsx";
import { i18n } from "./i18n.ts";
import { externalLinkUrl, openExternalLink } from "./link-opening.ts";
import type { Plugin } from "./plugin-state.ts";
import { opensFileTab } from "./shell/FileOpenDialogs.tsx";
import { defaultViewFileActions } from "./views/view-file-actions.ts";
import type { ViewScreen } from "./views/view-api.ts";

export type PluginDestination = { id: string; name: string; sourceId?: string };
export type PluginNavigation = { destination?: PluginDestination; screens: ViewScreen[]; open(screen: ViewScreen): void };
type Shot = { caption: string; mime: "image/png" | "image/jpeg" | "image/webp"; base64: string };
type Intro = { summary: string; features: string[]; notes: string[]; images: Shot[] };
type Overview = {
  source: "overview" | "readme";
  markdown: string;
  images: ({ file: string } & (Omit<Shot, "caption"> | { introIndex: number }))[];
};

function inlineText(block: ReturnType<typeof parseOverview>["tokens"][number]) {
  return block.children?.map(child => child.type === "softbreak" || child.type === "hardbreak" ? " " : child.content).join("") ?? block.content;
}

type PluginAbout = {
  overview?: Overview;
  searchText?: string;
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
        const about = value.about as PluginAbout | null;
        if (about?.overview?.source === "overview") {
          about.searchText = parseOverview(about.overview.markdown).tokens.map(inlineText).join("\n");
        }
        return about;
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
    if (!result || result === "failed") return [];
    const { intro, searchText } = result;
    const words = intro ? [intro.summary, ...intro.features, ...intro.notes, ...intro.images.map(image => image.caption)] : [];
    if (searchText) words.push(searchText);
    return words;
  };
  return { key, about: value === "failed" ? undefined : value, feedback, keywords };
}

const url = (image: Omit<Shot, "caption">) => `data:${image.mime};base64,${image.base64}`;

function PluginZoom({ shot, open, change }: { shot: Shot; open: boolean; change(open: boolean): void }) {
  return <Dialog open={open} onOpenChange={change}>
    <DialogContent className="plugin-zoom">
      <Button variant="ghost" className="h-auto p-0" aria-label={i18n.t("Close")} onClick={() => change(false)}><img src={url(shot)} alt={shot.caption} /></Button>
      <DialogTitle>{shot.caption}</DialogTitle>
    </DialogContent>
  </Dialog>;
}

function renderOverview(overview: Overview, intro: Intro | null, name: string) {
  const { md, tokens } = parseOverview(overview.markdown);
  const images = new Map(overview.images.map(item => [item.file,
    "introIndex" in item ? intro?.images[item.introIndex] : item]));
  const shots: Shot[] = [];
  if (tokens[0]?.type === "heading_open" && tokens[0].tag === "h1" &&
      inlineText(tokens[1]).trim() === name) tokens.splice(0, 3);

  // The plugin name is h1. Keep the author's hierarchy below it.
  const firstLevel = tokens.reduce((level, token) =>
    token.type === "heading_open" ? Math.min(level, Number(token.tag[1])) : level, 6);
  const shift = 2 - firstLevel;
  for (const [index, block] of tokens.entries()) {
    if (block.type === "heading_open" || block.type === "heading_close") {
      block.tag = "h" + Math.min(6, Number(block.tag[1]) + shift);
    }
    if (block.children?.length === 1 && block.children[0].type === "image" &&
        tokens[index - 1]?.type === "paragraph_open" && images.has(overviewImageFile(block.children[0].attrGet("src") ?? ""))) {
      tokens[index - 1].hidden = tokens[index + 1].hidden = true;
      block.children[0].block = true;
    }
  }
  // Only explicit web URLs and fragments can reach an anchor, even for autolinks.
  const links: boolean[] = [];
  md.renderer.rules.link_open = (tokens, index) => {
    const href = tokens[index].attrGet("href") ?? "";
    const linked = href.startsWith("#") || !!externalLinkUrl(href);
    links.push(linked);
    return linked ? '<a href="' + md.utils.escapeHtml(href) + '">' : "";
  };
  md.renderer.rules.link_close = () => links.pop() ? "</a>" : "";
  md.renderer.rules.image = (tokens, index) => {
    const token = tokens[index];
    const image = images.get(overviewImageFile(token.attrGet("src") ?? ""));
    if (!image) return md.utils.escapeHtml(token.content);
    shots.push({ ...image, caption: token.content });
    return token.block ? '<figure class="plugin-shots"></figure>' : '<span class="plugin-inline-image"></span>';
  };
  return { html: { __html: md.renderer.render(tokens, md.options, {}) }, shots };
}

function followOverviewLink(event: React.MouseEvent<HTMLDivElement>) {
  const anchor = event.target instanceof Element && event.target.closest("a[href]");
  if (!anchor) return;
  event.preventDefault();
  const href = anchor.getAttribute("href")!;
  if (!href.startsWith("#")) { openExternalLink(href); return; }
  let target: string;
  try { target = decodeURIComponent(href.slice(1)).toLowerCase(); } catch { return; }
  for (const heading of event.currentTarget.querySelectorAll<HTMLElement>(".heading")) {
    const text = heading.textContent.trim().toLowerCase();
    if (text === target || text.replace(/[^\p{L}\p{N}_\s-]/gu, "").replace(/\s+/g, "-") === target) {
      heading.scrollIntoView({ block: "start" });
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      break;
    }
  }
}

export function PluginOverview({ overview, intro, name, version }: {
  overview: Overview; intro: Intro | null; name: string; version?: string | null;
}) {
  const body = useRef<HTMLDivElement>(null);
  const { html, shots } = useMemo(() => renderOverview(overview, intro, name), [overview, intro, name]);
  const [slots, setSlots] = useState<Element[]>([]);
  const [zoom, setZoom] = useState<Shot>();
  useLayoutEffect(() => {
    // Markdown supplies positions only. React owns the image data and the zoom controls.
    setSlots(Array.from(body.current!.querySelectorAll("figure, .plugin-inline-image")));
  }, [html]);
  return <div className="plugin-overview" onClick={followOverviewLink}>
    {version && <p className="type-helper">{i18n.t("About the new version {{version}}.", { version })}</p>}
    {overview.source === "readme" && <p className="type-helper">{i18n.t("From this plugin's README.")}</p>}
    <div className="assistant-markdown" ref={body} dangerouslySetInnerHTML={html} />
    {slots.map((slot, index) => {
      const shot = shots[index];
      if (!shot) return null;
      const image = <img src={url(shot)} alt={shot.caption} />;
      return createPortal(slot.tagName === "FIGURE" ? <>
        <Button variant="ghost" aria-label={i18n.t("Enlarge {{caption}}", { caption: shot.caption || name })} onClick={() => setZoom(shot.caption ? shot : { ...shot, caption: name })}>{image}</Button>
        {shot.caption && <figcaption className="type-helper">{shot.caption}</figcaption>}
      </> : image, slot, String(index));
    })}
    {zoom && <PluginZoom shot={zoom} open change={open => { if (!open) setZoom(undefined); }} />}
  </div>;
}

export function PluginIntroduction({ intro, version }: { intro: Intro; version?: string | null }) {
  const [index, select] = useState(0);
  const [zoom, setZoom] = useState(false);
  const shot = intro.images[index];
  const notice = version && i18n.t("About the new version {{version}}.", { version });
  return <>
    <div className="plugin-media">
    {shot && <figure className="plugin-shots">
      <Button variant="ghost" aria-label={i18n.t("Enlarge {{caption}}", { caption: shot.caption })} onClick={() => setZoom(true)}>
        <img src={url(shot)} alt={shot.caption} />
      </Button>
      <figcaption className="type-helper"><span>{shot.caption}</span>{notice && <span>{notice}</span>}</figcaption>
      {intro.images.length > 1 && <div className="settings-actions">{intro.images.map((image, i) =>
        <Button key={i} variant="ghost" aria-label={image.caption} aria-pressed={index === i} onClick={() => select(i)}>
          <img src={url(image)} alt="" />
        </Button>)}</div>}
      <PluginZoom shot={shot} open={zoom} change={setZoom} />
    </figure>}
    {!shot && notice && <p className="type-helper">{notice}</p>}
    </div>
    <div className="plugin-intro">
      <section><h4 className="type-section-title">{i18n.t("What you can do")}</h4>
      <ul>{intro.features.map((line, i) => <li key={i}>{line}</li>)}</ul>
      </section>
      {!!intro.notes.length && <section><h4 className="type-section-title">{i18n.t("Things to know")}</h4>
        <ul>{intro.notes.map((line, i) => <li key={i}>{line}</li>)}</ul></section>}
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
  const needsInput = installed
    ? installed.secrets?.declarations.some(secret => !secret.configured) ||
      Object.keys(installed.settingsSchema?.properties ?? {}).some(id => installed.settings?.[id] == null || installed.settings[id] === "")
    : usage && (usage.settings.length > 0 || usage.secrets.length > 0);
  const off = installed && !installed.enabled && !installed.activation;
  const actions = usage?.fileActions ?? [];
  const readers = usage?.timeseriesReaders ?? [];
  const files = actions.length || readers.length;
  if (!usage && !installed || installed?.artifactChanged) return null;
  return <section className="plugin-guide" data-fresh={fresh}>
    <h4 className="type-section-title">{fresh ? <><Check />{i18n.t("Installed. Here’s how to get started.")}</> : i18n.t(off ? "How to use after turning it on" : "How to use")}</h4>
    <ul>
      {needsInput && <li><Settings /><span>{i18n.t(installed ? "Enter connection details below." : "Enter connection details after installation.")}</span></li>}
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
