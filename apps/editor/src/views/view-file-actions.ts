import { fileActionMatchDepth, matchesFileAction } from "../../shared/plugin-file-actions.ts";
import type { ViewScreen } from "./view-api.ts";
import type { TabPlacement } from "../document-tabs.ts";

export function viewFileActions(screens: readonly ViewScreen[], path: string) {
  const entries = screens.flatMap(screen =>
    (screen.fileActions ?? []).filter(action => matchesFileAction(action, path)).map(action => ({ screen, action })));
  entries.sort((a, b) => a.screen.plugin.localeCompare(b.screen.plugin));
  return entries.map(entry => {
    const { screen, action } = entry;
    const duplicate = entries.some(other => other !== entry && other.action.label === action.label);
    return { ...entry, key: `${screen.plugin}:${action.id}`, label: duplicate ? `${action.label} (${screen.title})` : action.label };
  });
}

/** Most specific default-open plugin actions for `path`; pass `minDepth = 2` to require a compound extension. */
export function defaultViewFileActions(screens: readonly ViewScreen[], path: string, minDepth = 1) {
  const matches = viewFileActions(screens, path)
    .filter(({ action }) => action.openByDefault)
    .map(entry => ({ entry, depth: fileActionMatchDepth(entry.action, path) }))
    .filter(({ depth }) => depth >= minDepth);
  const best = matches.reduce((max, item) => Math.max(max, item.depth), 0);
  return matches.filter(({ depth }) => depth === best).map(({ entry }) => entry);
}

export type ViewFileAction = ReturnType<typeof viewFileActions>[number];
export type OpenPluginFile = (entry: ViewFileAction, path: string, placement?: TabPlacement) => boolean;
