import { useCallback, useRef, useState } from "react";
import { readWebLibrary, writeWebLibrary, type WebEntry, type WebLibrary } from "../preferences.ts";
import { webUrl, withoutCredentials, type WebPage } from "../../shared/web-tab.ts";

type Action = { type: "visit"; page: WebPage; refresh: boolean }
  | { type: "add"; entry: WebEntry }
  | { type: "rename"; url: string; title: string }
  | { type: "remove"; url: string }
  | { type: "forget"; url?: string };

export function updateWebLibrary(state: WebLibrary, action: Action): WebLibrary {
  let { favorites, recent, icons } = state;
  switch (action.type) {
    case "visit": {
      const { page, refresh } = action;
      const url = webUrl(page.url);
      if (!url || !page.shown || page.loading || page.error) return state;
      const entry = { url: url.href, title: withoutCredentials(page.title.trim()) || url.host };
      // Late title and icon events must neither reorder nor resurrect a cleared visit.
      recent = refresh ? recent.map(row => row.url === url.href ? entry : row)
        : [entry, ...recent.filter(row => row.url !== url.href)].slice(0, 100);
      if (page.icon) icons = { ...icons, [url.origin]: page.icon };
      break;
    }
    case "add": {
      const url = webUrl(action.entry.url);
      if (!url || favorites.some(row => row.url === url.href)) return state;
      favorites = [...favorites, { url: url.href, title: withoutCredentials(action.entry.title.trim()) || url.host }];
      break;
    }
    case "rename":
      favorites = favorites.map(row => row.url === action.url ? { ...row, title: withoutCredentials(action.title) } : row);
      break;
    case "remove":
      favorites = favorites.filter(row => row.url !== action.url);
      break;
    case "forget":
      recent = action.url ? recent.filter(row => row.url !== action.url) : [];
      break;
  }
  const origins = new Set([...favorites, ...recent].map(row => new URL(row.url).origin));
  return { favorites, recent, icons: Object.fromEntries(Object.entries(icons).filter(([origin]) => origins.has(origin))) };
}

export function webRows({ favorites, recent }: WebLibrary, query = "") {
  const saved = new Set(favorites.map(row => row.url));
  const term = query.trim().toLocaleLowerCase();
  const matches = (row: WebEntry) => !term || row.title.toLocaleLowerCase().includes(term) || row.url.toLocaleLowerCase().includes(term);
  return { favorites: favorites.filter(matches), recent: recent.filter(row => !saved.has(row.url) && matches(row)) };
}

export function webSuggestions(library: WebLibrary, query: string) {
  if (!query.trim()) return [];
  const { favorites, recent } = webRows(library, query);
  return [...favorites, ...recent].slice(0, 6);
}

export function useWebLibrary(enabled: boolean) {
  const [library, setLibrary] = useState<WebLibrary>(() =>
    enabled ? readWebLibrary() : { favorites: [], recent: [], icons: {} });
  // Native visits and toolbar actions can arrive before the next render.
  const latest = useRef(library);
  const dispatch = useCallback((action: Action) => {
    if (!enabled) return;
    const next = updateWebLibrary(latest.current, action);
    if (next === latest.current) return;
    latest.current = next;
    writeWebLibrary(next);
    setLibrary(next);
  }, [enabled]);
  return { library, dispatch };
}
export type WebLists = ReturnType<typeof useWebLibrary>;
