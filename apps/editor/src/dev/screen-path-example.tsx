import { useTranslation } from "react-i18next";
import { useRef, useState } from "react";
import { useScreenPathPicker } from "../views/screen-path-picker.tsx";
import { PickerFoldersContext, pickerFavorites } from "../shell/picker-folders.ts";
import type { HostClient } from "../host-client.ts";
import { Button } from "../components/ui/button.tsx";

/** Synthetic Host only. Change favorites during the first request to exercise a pending selection. */
export function ScreenPathExample() {
  const {t}=useTranslation();
  const lifetime = useRef(new AbortController());
  const [roots, setRoots] = useState(["/example"]), [result, setResult] = useState("");
  const nextRoots = useRef<string[] | undefined>(undefined);
  const [client] = useState<HostClient>(() => ({ assertCurrent() {}, url: path => path, crossOrigin: undefined, async request(url) {
    if (nextRoots.current) { setRoots(nextRoots.current); nextRoots.current = undefined; }
    const root = {name:"Host",path:"/"};
    const example = {name:"Example",path:"/example"};
    if (url === "/api/folder-places") return Response.json({places:[{kind:"root",...root}]});
    if (new URLSearchParams(url.split("?")[1]).get("path") === "/") {
      return Response.json({path:"/",crumbs:[root],entries:[{kind:"folder",...example},{kind:"file",name:"Notes.txt",path:"/Notes.txt"}]});
    }
    return Response.json({path:"/example",crumbs:[root,example],entries:[
      {kind:"file",path:"/example/data.CSV",name:"data.CSV"}, {kind:"file",path:"/example/settings.json",name:"settings.json"}, {kind:"file",path:"/example/README",name:"README"}, {kind:"file",path:"/example/source.pdf",name:"source.pdf"}, {kind:"document",path:"/example/report.md",name:"report.md"}]});
  } }));
  const {pickPath, dialog} = useScreenPathPicker(client, roots, lifetime);
  const choose = (kind: "pdf" | "document" | "folder" | "file", change?: string[], extensions?: string[], scope?: "opened" | "host") => {
    nextRoots.current = change;
    void pickPath({kind,scope,...(kind === "file" ? {extensions} : {})}).then(value => setResult(JSON.stringify(value))).catch(error => setResult(error.name));
  };
  return <section aria-label="Screen path selection"><h2>Screen path selection</h2>
    <p>Synthetic Host. Current favorite: {roots[0] ?? "none"}. Picking a path does not add a favorite.</p>
    <div className="ui-gallery-row"><Button variant="outline" onClick={() => choose("pdf")}>Choose PDF example</Button>
      <Button variant="outline" onClick={() => choose("file")}>Choose file example</Button>
      <Button variant="outline" onClick={() => choose("file", undefined, [".csv"])}>Choose CSV example</Button>
      <Button variant="outline" onClick={() => choose("document")}>Choose document example</Button>
      <Button variant="outline" disabled={!roots.length} onClick={() => choose("folder", [], undefined, "opened")}>Pick while folder closes</Button>
      <Button variant="outline" disabled={!roots.length} onClick={() => choose("folder", [], undefined, "host")}>Pick on Host while folder closes</Button>
      <Button variant="outline" disabled={!!roots.length} onClick={() => choose("folder", ["/example"])}>Pick while adding a favorite</Button>
      <Button variant="outline" disabled={roots[0] !== "/example"} onClick={() => choose("folder", ["/"])}>Pick while opening the parent</Button>
      <Button variant="outline" disabled={roots[0] === "/example"} onClick={() => setRoots(["/example"])}>Restore example folder</Button></div>
    <details hidden={!result}><summary>{t("Details")}</summary><output>{result}</output></details>
    <PickerFoldersContext.Provider value={{host: client.url("/"), favorites: pickerFavorites(roots.map(root => ({root}))), recent: []}}>{dialog}</PickerFoldersContext.Provider></section>;
}
