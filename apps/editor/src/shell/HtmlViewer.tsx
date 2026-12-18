import { useEffect, useImperativeHandle, useState, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { HTML_PREVIEW_API, htmlPreviewAuthority } from "../../shared/html-preview.ts";
import type { HostClient } from "../host-client.ts";
import { InPlaceStatus } from "../ui/primitives.tsx";

type Preview = { id: string; url: string; revision: string };
export type HtmlViewerHandle = { reload(): void; openInBrowser(): void; observe(revision: string | null): void };

export function HtmlViewer({ client, root, path, label, ref }: {
  /** root fixes the hidden-name and link checks for the tab's lifetime; the scope serves the file's own folder. */
  client: HostClient; root: string; path: string; label: string; ref: Ref<HtmlViewerHandle>;
}) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState<Preview>();
  const [problem, setProblem] = useState<"unavailable" | "failed">();
  const [attempt, retry] = useState(0);
  const [generation, increment] = useState(0);
  const reload = () => { if (preview && !problem) increment(value => value + 1); else retry(value => value + 1); };
  useImperativeHandle(ref, () => ({
    reload,
    openInBrowser() { if (preview && !problem) window.open(preview.url, "_blank", "noopener,noreferrer"); },
    observe(revision) {
      if (!preview || (!problem && revision === preview.revision)) return;
      if (revision === null) { setProblem("failed"); return; }
      setPreview({ ...preview, revision });
      setProblem(undefined);
      increment(value => value + 1);
    },
  }));
  useEffect(() => {
    let disposed = false;
    let scope: Preview | undefined;
    let renew: ReturnType<typeof setInterval> | undefined;
    function release(id: string) {
      void client.request(HTML_PREVIEW_API, { method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }), keepalive: true }).catch(() => { /* The Host expires abandoned scopes. */ });
    }
    setPreview(undefined);
    setProblem(undefined);
    void (async () => {
      try {
        const response = await client.request(HTML_PREVIEW_API, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ root, path }),
        });
        if (response.status === 404) { if (!disposed) setProblem("unavailable"); return; }
        if (!response.ok) throw new Error();
        const result = await response.json() as Preview;
        const url = new URL(result.url);
        const host = new URL(client.url("/"), window.location.href);
        if (url.protocol !== "http:" || url.username || url.password || url.port !== host.port ||
            htmlPreviewAuthority.exec(url.host)?.[1] !== result.id || typeof result.revision !== "string") throw new Error();
        scope = result;
        if (disposed) { release(result.id); return; }
        setPreview(result);
        renew = setInterval(() => {
          void client.request(`${HTML_PREVIEW_API}?id=${result.id}`).then(next => {
            if (!disposed && next.status === 404) retry(value => value + 1);
          }).catch(() => { /* An interrupted check can resume on the next interval. */ });
        }, 5 * 60_000);
      } catch { if (!disposed) setProblem("failed"); }
    })();
    return () => {
      disposed = true;
      clearInterval(renew);
      if (scope) release(scope.id);
    };
  }, [client, root, path, attempt]);

  if (problem) return <InPlaceStatus tone="error">{t(problem === "unavailable" ? "HTML preview is unavailable on this connection."
    : "The HTML file could not be previewed.")}</InPlaceStatus>;
  if (!preview) return <InPlaceStatus>{t("Loading…")}</InPlaceStatus>;
  return <iframe className="html-viewer" key={generation} src={preview.url} title={label} referrerPolicy="no-referrer"
    sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads" />;
}
