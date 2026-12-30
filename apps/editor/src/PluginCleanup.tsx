import { useState } from "react";
import { CopyButton } from "./components/CopyButton.tsx";
import { NotificationSource } from "./components/ui/notification-center.tsx";
import { i18n } from "./i18n.ts";
import { PluginSourceError, type usePlugins } from "./plugin-state.ts";
import { sourceError, type Source } from "./plugin-source-registry.ts";

export type CleanupNotice =
  | { kind: "bundles"; key: string; source: Source; count: number; files?: string[] }
  | { kind: "storage" | "data"; plugin: string; name: string; path: string };

// One operation owns its retry list, including after the source selection or tab changes.
export function PluginCleanup({ notice, change, resolve }: {
  notice: CleanupNotice; change: ReturnType<typeof usePlugins>["change"]; resolve(): void;
}) {
  const [files, setFiles] = useState(notice.kind === "bundles" ? notice.files : undefined);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState("");
  const retry = async () => {
    if (pending) return;
    setPending(true);
    setProblem("");
    try {
      if (notice.kind === "storage") {
        await change("storage-clear", { unregisteredId: notice.plugin });
        resolve();
      } else if (notice.kind === "bundles" && files?.length) {
        const result = await change("cleanup-bundles", { source: notice.source.sourceId, files });
        if (result.unreferencedFiles?.length) setFiles(result.unreferencedFiles);
        else resolve();
      }
    } catch (error) {
      if (notice.kind === "storage" && error instanceof PluginSourceError && error.code === "plugin_already_registered") resolve();
      else setProblem(notice.kind === "bundles" ? sourceError(error) : i18n.t("Could not confirm deletion."));
    } finally { setPending(false); }
  };
  const message = notice.kind === "bundles"
    ? files?.length ? i18n.t("The list was updated. These files could not be deleted.")
      : i18n.t("The list was updated. Bundle files still in the folder: {{count}}.", { count: notice.count })
    : notice.kind === "data" ? i18n.t("Could not delete the data folder.")
      : i18n.t("Could not delete the saved values. Reinstalling this plugin will reuse them.");
  const canRetry = notice.kind === "storage" || !!files?.length;
  return <NotificationSource items={[{
    id: notice.kind, severity: "warning", message,
    context: notice.kind === "bundles" ? notice.source.name ?? notice.source.path : notice.name,
    revision: JSON.stringify([files, problem, pending]),
    render: () => <>
      <p>{message}</p>
      {notice.kind === "bundles" ? files?.map(file => <p key={file} className="type-helper plugin-cleanup-file">{file}</p>)
        : <div className="plugin-cleanup-path">
          <p className="type-helper plugin-cleanup-file">{notice.path}</p>
          <CopyButton text={notice.path} label={i18n.t("Copy path")} iconOnly />
        </div>}
      {problem && <p>{problem}</p>}
      {pending && <p>{i18n.t("Deleting files…")}</p>}
    </>,
    ...(canRetry && !pending ? { actionLabel: i18n.t("Retry deletion"), reveal: () => void retry() } : {}),
  }]} />;
}
