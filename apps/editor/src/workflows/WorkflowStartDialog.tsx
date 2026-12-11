import { useCallback, useId, useRef, useState } from "react";
import { Button } from "../components/ui/button.tsx";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../components/ui/dialog.tsx";
import { Input } from "../components/ui/input.tsx";
import type { HostClient } from "../host-client.ts";
import { i18n } from "../i18n.ts";
import { splitDocumentPath } from "../shell/document-path.ts";
import { FolderDialog } from "../shell/FolderDialog.tsx";
import { browseHostFolder, folderPlaces, requestFolder } from "../shell/folder-requests.ts";
import { FieldError } from "../ui/primitives.tsx";
import { useMessageState, type UiMessage } from "../ui-message.ts";
import type { WorkflowSummary } from "../../shared/workflows.ts";

export function WorkflowStartDialog({ workflow, client, opener, pending, start, close }: {
  workflow: WorkflowSummary; client: HostClient; opener: HTMLElement; pending: boolean;
  start(input: Record<string, string>): Promise<UiMessage | undefined>; close(): void;
}) {
  const [values, setValues] = useState(() => new Map<string, string>());
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useMessageState();
  const choose = useRef<HTMLButtonElement>(null);
  const [submit, setSubmit] = useState<HTMLButtonElement | null>(null);
  const errorId = useId();
  const fieldId = useId();
  const browse = useCallback(async (path: string) => {
    // The browse operation supplies Host breadcrumbs. The ordinary folder listing includes all file kinds.
    const location = await browseHostFolder(path, undefined, client);
    const { entries } = await requestFolder(location.path, undefined, false, client);
    return { ...location, entries };
  }, [client]);
  const places = useCallback(() => folderPlaces(client), [client]);
  const file = values.get("file");

  return <Dialog open onOpenChange={open => { if (!open && !pending) close(); }}>
    <DialogContent finalFocus={() => opener} showCloseButton={!pending}>
      <DialogHeader><DialogTitle>{i18n.t("Run {{name}}", { name: workflow.name })}</DialogTitle></DialogHeader>
      <form className="workflow-inputs" onSubmit={async event => {
        event.preventDefault();
        if (!pending) {
          setProblem("");
          const failure = await start(Object.fromEntries(values));
          if (failure) setProblem(failure);
        }
      }}>
        {workflow.triggerInputs.map((name, index) => {
          const id = `${fieldId}-${index}`;
          if (name === "file") return <div className="workflow-input" key={name}>
            <span className="form-label" id={id}>{i18n.t("File")}</span>
            <Button ref={choose} type="button" variant="outline" aria-labelledby={`${id} ${id}-value`} disabled={pending}
              onClick={() => setPicking(true)}>
              <span id={`${id}-value`} className="workflow-clip" title={file}>{file ? splitDocumentPath(file).name : i18n.t("Choose file")}</span>
            </Button>
          </div>;
          return <label key={name} className="workflow-input" htmlFor={id}>
            <span className="form-label">{name === "name" ? i18n.t("Name") : name}</span>
            <Input id={id} value={values.get(name) ?? ""} required disabled={pending} onChange={event => {
              setValues(previous => new Map(previous).set(name, event.target.value));
              setProblem("");
            }} />
          </label>;
        })}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={close}>{i18n.t("Cancel")}</Button>
          <Button ref={setSubmit} type="submit" disabled={pending || (workflow.triggerInputs.includes("file") && !file)}
            aria-describedby={problem ? errorId : undefined}>{i18n.t("Run workflow")}</Button>
        </DialogFooter>
        <FieldError anchor={submit} id={errorId}>{problem}</FieldError>
      </form>
      <FolderDialog open={picking} choose="file" selectOnly title={i18n.t("Choose file")} initialPath={file ? splitDocumentPath(file).directory : ""}
        recent={[]} browse={browse} places={places} returnFocus={choose} onClose={() => setPicking(false)} onOpen={async path => {
          setValues(previous => {
            const next = new Map(previous).set("file", path);
            if (workflow.triggerInputs.includes("name")) {
              const filename = splitDocumentPath(path).name;
              const dot = filename.lastIndexOf(".");
              next.set("name", dot > 0 ? filename.slice(0, dot) : filename);
            }
            return next;
          });
          setProblem("");
          setPicking(false);
          return "";
        }} />
    </DialogContent>
  </Dialog>;
}
