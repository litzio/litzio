import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import type { HostClient } from "../host-client.ts";
import { i18n } from "../i18n.ts";
import { browseHostFolder, folderPlaces } from "../shell/folder-requests.ts";
import { NEW_LOCATION_VARIANT_KEY, NewDialog, newLocationVariant, type NewDestination, type NewLocationVariant } from "../shell/NewDialog.tsx";
import { applyTheme, currentTheme } from "../theme.ts";
import { useScreenPathPicker } from "../views/screen-path-picker.tsx";

/**
 * Spike #2728 only. Synthetic Host folders for comparing the New/Save location drafts.
 * Nothing here reads or writes real files.
 */
type Node = { kind: "folder" | "document" | "file" | "image"; size?: number; modifiedAt?: string; children?: Record<string, Node> };
const folder = (children: Record<string, Node>, modifiedAt = "2026-12-15T09:12:00"): Node => ({ kind: "folder", modifiedAt, children });
const doc = (size: number, modifiedAt: string): Node => ({ kind: "document", size, modifiedAt });
const file = (size: number, modifiedAt: string): Node => ({ kind: "file", size, modifiedAt });

const ROOT = "D:\\";
const WORK = "D:\\업무";
const PROJECT = "D:\\업무\\프로젝트-가";
const tree: Node = folder({
  "업무": folder({
    "프로젝트-가": folder({
      "설계": folder({
        "회로": folder({
          "시험": folder({
            "회로-1.litzsim": file(18_240, "2026-12-18T15:20:00"),
            "측정-메모.md": doc(2_310, "2026-12-18T16:05:00"),
          }),
          "전원부.litzsim": file(41_880, "2026-12-17T11:42:00"),
          "제어부.litzsim": file(36_120, "2026-12-16T10:08:00"),
          "회로-개요.md": doc(5_402, "2026-12-16T09:30:00"),
        }),
        "검토-의견.md": doc(3_120, "2026-12-12T14:00:00"),
        "사양서.md": doc(12_804, "2026-12-11T17:25:00"),
      }),
      "보고서": folder({
        "1분기.md": doc(8_220, "2026-04-02T10:00:00"),
        "2분기.md": doc(9_014, "2026-07-03T10:00:00"),
      }),
      "자료": folder({ "참고-그림.png": { kind: "image", size: 182_400, modifiedAt: "2026-11-28T13:10:00" } }),
      "개요.md": doc(4_096, "2026-12-10T09:00:00"),
      "일정.md": doc(1_840, "2026-12-19T08:45:00"),
    }),
    "프로젝트-나": folder({ "요구사항.md": doc(6_300, "2026-12-01T09:00:00") }),
    "회의록": folder({ "12월-정기.md": doc(2_048, "2026-12-14T18:00:00") }),
  }),
});

const parts = (path: string) => path.replace(/^D:\\?/, "").split("\\").filter(Boolean);
const lookup = (path: string) => parts(path).reduce<Node | undefined>((node, name) => node?.children?.[name], tree);
const join = (parent: string, name: string) => parent.endsWith("\\") ? parent + name : parent + "\\" + name;

function listing(path: string) {
  const node = lookup(path);
  if (!node?.children) return Response.json({ error: "Folder not found." }, { status: 404 });
  const names = parts(path);
  const crumbs = [{ name: "D:", path: ROOT }, ...names.map((name, index) => ({ name, path: "D:\\" + names.slice(0, index + 1).join("\\") }))];
  const folderPath = names.length ? "D:\\" + names.join("\\") : ROOT;
  return Response.json({ path: folderPath, crumbs, entries: Object.entries(node.children).map(([name, child]) => ({
    kind: child.kind, name, path: join(folderPath, name), size: child.kind === "folder" ? undefined : child.size, modifiedAt: child.modifiedAt,
  })) });
}

const client: HostClient = {
  assertCurrent() {}, url: path => path, crossOrigin: undefined,
  async request(url) {
    const [route, query = ""] = url.split("?");
    const params = new URLSearchParams(query);
    if (route === "/api/folder-places") return Response.json({ places: [
      { kind: "home", name: "Home", path: WORK }, { kind: "drive", name: "D:", path: ROOT }] });
    if (route === "/api/folder-browse") return listing(params.get("path") ?? ROOT);
    if (route === "/api/file-target") {
      const directory = params.get("directory") ?? "", name = params.get("name") ?? "";
      return Response.json({ path: join(directory, name), exists: !!lookup(directory)?.children?.[name] });
    }
    return Response.json({ error: "Not in this example." }, { status: 404 });
  },
};

const destinations: NewDestination[] = [
  { path: PROJECT, label: "프로젝트-가" },
  { path: join(PROJECT, "설계"), label: "프로젝트-가\\설계" },
  { path: join(PROJECT, "설계\\회로"), label: "프로젝트-가\\설계\\회로" },
  { path: join(PROJECT, "보고서"), label: "프로젝트-가\\보고서" },
  { path: join(PROJECT, "자료"), label: "프로젝트-가\\자료" },
  { path: join(WORK, "프로젝트-나"), label: "프로젝트-나" },
  { path: join(WORK, "회의록"), label: "회의록" },
];

type Case = "new" | "save" | "fixed";

export function NewLocationSpike() {
  useTranslation();
  const [variant, setVariant] = useState<NewLocationVariant>(newLocationVariant);
  const [open, setOpen] = useState<Case>();
  const [result, setResult] = useState("");
  const [, setRevision] = useState(0);
  const lifetime = useRef(new AbortController());
  const browse = useCallback((path: string) => browseHostFolder(path, "all", client), []);
  const places = useCallback(() => folderPlaces(client), []);
  const createFolder = useCallback(async (parent: string, name: string) => {
    const node = lookup(parent);
    if (!node?.children) return "Folder not found.";
    if (node.children[name]) return i18n.t("A file or folder with this name already exists.");
    node.children[name] = folder({}, new Date().toISOString());
    return "";
  }, []);
  const create = async (directory: string, name: string) => {
    if (lookup(directory)?.children?.[name]) return i18n.t("A file or folder with this name already exists.");
    setResult(join(directory, name));
    return "";
  };
  const location = { destinations, directory: join(PROJECT, "설계\\회로"), onCreateFolder: createFolder };
  const { pickPath, dialog } = useScreenPathPicker(client, [PROJECT], lifetime, location);
  const choose = (next: NewLocationVariant) => {
    if (next === "current") localStorage.removeItem(NEW_LOCATION_VARIANT_KEY); else localStorage.setItem(NEW_LOCATION_VARIANT_KEY, next);
    setVariant(next);
  };
  const chooser = { browse, places, onCreateFolder: createFolder };
  const saveChooser = { browse, places };
  return <main className="new-location-spike" style={{ padding: "var(--space-6)", display: "grid", gap: "var(--space-4)", alignContent: "start", minHeight: "100dvh", background: "var(--id-color-canvas)", color: "var(--id-color-text)" }}>
    <h1 style={{ margin: 0, fontSize: "var(--font-size-lg, 1.125rem)" }}>#2728 새 파일 위치 시안 (개발 전용)</h1>
    <div className="flex flex-wrap gap-2" role="group" aria-label="Variant">
      {(["current", "a", "b"] as const).map(value => <Button key={value} size="sm" variant={variant === value ? "default" : "outline"} aria-pressed={variant === value} onClick={() => choose(value)}>{value === "current" ? "Current" : value.toUpperCase()}</Button>)}
      <Button size="sm" variant="ghost" onClick={() => { void i18n.changeLanguage(i18n.language === "ko" ? "en" : "ko"); setRevision(value => value + 1); }}>{i18n.language === "ko" ? "English" : "한국어"}</Button>
      <Button size="sm" variant="ghost" onClick={() => { void applyTheme(currentTheme() === "dark" ? "light" : "dark").then(() => setRevision(value => value + 1)); }}>Theme</Button>
    </div>
    <div className="flex flex-wrap gap-2" role="group" aria-label="Case">
      <Button variant="outline" onClick={() => setOpen("new")}>New document</Button>
      <Button variant="outline" onClick={() => setOpen("save")}>Save as</Button>
      <Button variant="outline" onClick={() => setOpen("fixed")}>Save as (same folder)</Button>
      <Button variant="outline" onClick={() => void pickPath({ kind: "newFile", extension: ".litzsim", title: "새 회로", defaultName: "회로-2" })
        .then(value => setResult(JSON.stringify(value))).catch(error => setResult(String(error)))}>Plugin new file</Button>
    </div>
    <output className="sr-only" data-testid="spike-result">{result}</output>
    <NewDialog open={open === "new"} busy={false} destinations={destinations} directory={PROJECT} chooseFolder={chooser}
      onCreate={create} onClose={() => setOpen(undefined)} />
    <NewDialog open={open === "save" || open === "fixed"} busy={false}
      newFile={{ extension: ".md", defaultName: "사양서-사본.md", title: i18n.t("Save as…"), submitLabel: i18n.t("Save") }}
      destinations={destinations} directory={join(PROJECT, "설계")} fixedDirectory={open === "fixed"} chooseFolder={saveChooser}
      onCreate={create} onClose={() => setOpen(undefined)} />
    {dialog}
  </main>;
}
