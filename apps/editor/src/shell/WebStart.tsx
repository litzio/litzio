import { useRef, useState } from "react";
import { Ellipsis, Globe, Pencil, Star, X } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { ContextMenu } from "@/components/ui/context-menu.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu.tsx";
import { Input } from "@/components/ui/input.tsx";
import { PanelScroll } from "@/components/ui/scrollbar.tsx";
import { i18n } from "../i18n.ts";
import type { WebEntry, WebLibrary } from "../preferences.ts";
import { webRows, type WebLists } from "./web-library.ts";

export function WebRow({ entry, icons }: { entry: WebEntry; icons: WebLibrary["icons"] }) {
  const url = new URL(entry.url);
  const icon = icons[url.origin];
  return <>
    {icon ? <img className="web-icon" src={icon} alt="" /> : <Globe aria-hidden="true" />}
    <span className="type-body truncate">{entry.title}</span>
    <span className="type-helper truncate">{url.host}</span>
  </>;
}

export function WebStart({ lists: { library, dispatch }, navigate }: { lists: WebLists; navigate(url: string): void }) {
  const { favorites, recent } = webRows(library);
  const [editing, setEditing] = useState<WebEntry>();
  const input = useRef<HTMLInputElement>(null);
  const row = (entry: WebEntry, favorite: boolean) => {
    const { title, url } = entry;
    const actions = favorite ? [
      { id: "rename", label: i18n.t("Rename favorite"), icon: <Pencil />, run: () => setEditing(entry) },
      { id: "remove", label: i18n.t("Remove from favorites"), icon: <Star />, run: () => dispatch({ type: "remove", url }) },
    ] : [
      { id: "add", label: i18n.t("Add to favorites"), icon: <Star />, run: () => dispatch({ type: "add", entry }) },
      { id: "forget", label: i18n.t("Remove from recent visits"), icon: <X />, run: () => dispatch({ type: "forget", url }) },
    ];
    return <ContextMenu key={url} actions={actions} trigger={<div className="web-entry">
      <Button variant="ghost" className="web-link" title={url} onClick={() => navigate(url)}>
        <WebRow entry={entry} icons={library.icons} />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={i18n.t("More actions for {{name}}", { name: title })} />}><Ellipsis /></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {actions.map(action => <DropdownMenuItem key={action.id} onClick={action.run}>{action.icon}{action.label}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>} />;
  };
  return <PanelScroll viewport={<div className="web-start" />}>
    <div className="web-lists">
      <h2 className="type-section-title">{i18n.t("Favorites")}</h2>
      {favorites.length ? favorites.map(entry => row(entry, true))
        : <p className="type-body">{i18n.t("Open a page and click the star next to the address to add it here.")}</p>}
      {!!recent.length && <>
        <h2 className="type-section-title">{i18n.t("Recent visits")}
          <Button variant="ghost" size="sm" onClick={() => dispatch({ type: "forget" })}>{i18n.t("Clear all")}</Button>
        </h2>
        {recent.slice(0, 8).map(entry => row(entry, false))}
      </>}
    </div>
    {editing && <Dialog open onOpenChange={open => { if (!open) setEditing(undefined); }}>
      <DialogContent showCloseButton={false} initialFocus={input}>
        <form className="grid gap-3" onSubmit={event => {
          event.preventDefault();
          if (!editing.title.trim()) return;
          dispatch({ type: "rename", url: editing.url, title: editing.title.trim() });
          setEditing(undefined);
        }}>
          <DialogHeader><DialogTitle>{i18n.t("Rename favorite")}</DialogTitle></DialogHeader>
          <label className="form-field"><span>{i18n.t("Name")}</span>
            <Input ref={input} value={editing.title} onFocus={event => event.currentTarget.select()}
              onChange={event => setEditing({ ...editing, title: event.target.value })} /></label>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setEditing(undefined)}>{i18n.t("Cancel")}</Button>
            <Button type="submit" size="sm" disabled={!editing.title.trim()}>{i18n.t("Rename")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>}
  </PanelScroll>;
}
