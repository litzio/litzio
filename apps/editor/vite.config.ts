import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { prepareSampleDocuments } from "./server/sample-documents.ts";
import { randomBytes } from "node:crypto";
import { LOCAL_FILE_ACCESS } from "./server/file-access.ts";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type ViteDevServer } from "vite";
import { faviconSvg } from "../../scripts/brand-icons.ts";
import { collectPackages, packageNotices } from "../../scripts/third-party-notices.ts";
import path from "node:path";
import { brand } from "../../brand.ts";
import { requestMethodRefusal, requestOriginAllowed } from "./server/host-request-policy.ts";
import { createHtmlPreviews } from "./server/html-preview.ts";
import { HTML_PREVIEW_API } from "./shared/html-preview.ts";
import { ResetGuard } from "./server/reset-guard.ts";

export default defineConfig({
  // Prebundle the lazy renderer/worker dependencies without fetching them until needed.
  // First-use dependency discovery must not reload the development editor and lose drafts.
  optimizeDeps: { include: ["mermaid", "diff", "pdfjs-dist"] },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@brand-icon": fileURLToPath(new URL(`../../${brand.icons.svg}`, import.meta.url)) + "?no-inline",
      "@brand-dark-icon": fileURLToPath(new URL(`../../${brand.icons.darkSvg}`, import.meta.url)) + "?no-inline",
    },
  },
  plugins: [
    {
      name: "pdf-font-assets",
      configureServer(server) {
        server.middlewares.use("/pdf-assets/", (req, res, next) => {
          const match = /^\/(cmaps|standard_fonts|wasm)\/([\w.-]+)$/.exec(req.url ?? "");
          if (!match) return next();
          try {
            const data = readFileSync(new URL(`./node_modules/pdfjs-dist/${match[1]}/${match[2]}`, import.meta.url));
            if (match[2]!.endsWith(".js")) res.setHeader("Content-Type", "text/javascript; charset=utf-8");
            res.end(data);
          }
          catch { next(); }
        });
      },
      generateBundle() {
        for (const directory of ["cmaps", "standard_fonts", "wasm"]) {
          const base = new URL(`./node_modules/pdfjs-dist/${directory}/`, import.meta.url);
          // WASM stays disabled; pdf.js loads its JS image decoders from wasmUrl.
          for (const name of readdirSync(base).filter(name => directory !== "wasm" || name.endsWith("_nowasm_fallback.js") || name.startsWith("LICENSE_"))) this.emitFile({ type: "asset", fileName: `pdf-assets/${directory}/${name}`, source: readFileSync(new URL(name, base)) });
        }
      },
    },
    {
      // Plugins can name any Lucide icon. One data chunk keeps them out of the first screen, where
      // importing the icon components would split the ones it shares into many small files.
      name: "lucide-shapes",
      resolveId: id => id === "virtual:lucide-shapes" ? "\0virtual:lucide-shapes" : undefined,
      async load(id) {
        if (id !== "\0virtual:lucide-shapes") return;
        const dist = fileURLToPath(new URL("./node_modules/lucide-react/dist/esm/", import.meta.url));
        const read = (file: string) => import(pathToFileURL(path.join(dist, file)).href);
        const { icons, ...exported } = await read("lucide-react.mjs");
        const files = readdirSync(path.join(dist, "icons")).filter(file => file.endsWith(".mjs") && file !== "index.mjs");
        const nodes = new Map((await Promise.all(files.map(file => read(`icons/${file}`))))
          .filter(module => module.__iconData).map(module => [module.default, module.__iconData.node]));
        const names = new Map(Object.entries(icons).map(([name, icon]) => [icon, name]));
        const shapes = Object.fromEntries([...names].map(([icon, name]) => [name, nodes.get(icon)]));
        // Skip the LucideX and XIcon spellings of each name.
        const aliases = Object.fromEntries(Object.entries(exported)
          .filter(([name, icon]) => names.has(icon) && !Object.hasOwn(shapes, name) && !/^Lucide|Icon$/.test(name))
          .map(([name, icon]) => [name, names.get(icon)]));
        const json = (value: unknown) => JSON.stringify(value, (key, item) => key === "key" ? undefined : item);
        return `export const shapes = ${json(shapes)};\nexport const aliases = ${json(aliases)};`;
      },
    },
    {
      name: "third-party-notices",
      generateBundle() {
        const editor = fileURLToPath(new URL("./", import.meta.url));
        // CSS sources are build-time dependencies but their content is shipped.
        const css = ["tailwindcss", "shadcn"].map(name => path.join(editor, "node_modules", name, "package.json"));
        const packages = collectPackages([...this.getModuleIds()].filter(id => !id.startsWith("\0")).map(id => id.split("?")[0]).concat(css), [editor]);
        const copied = ["Shadcn-copied-source.txt"].map(name => readFileSync(new URL(`./public/licenses/${name}`, import.meta.url), "utf8")).join("\n\n");
        this.emitFile({ type: "asset", fileName: "licenses/THIRD_PARTY_LICENSES.txt", source: packageNotices(packages) + "\n\n" + copied });
      },
    },
    react(),
    tailwindcss(),
    {
      name: "product-brand",
      configureServer(server) {
        server.middlewares.use("/favicon.ico", (_req, res) => { res.setHeader("Content-Type", "image/x-icon"); res.end(readFileSync(new URL(`../../${brand.icons.ico}`, import.meta.url))); });
        server.middlewares.use("/favicon.svg", (_req, res) => { res.setHeader("Content-Type", "image/svg+xml"); res.end(faviconSvg()); });
      },
      generateBundle() {
        this.emitFile({ type: "asset", fileName: "favicon.ico", source: readFileSync(new URL(`../../${brand.icons.ico}`, import.meta.url)) });
        this.emitFile({ type: "asset", fileName: "favicon.svg", source: faviconSvg() });
      },
      transformIndexHtml(html) {
        return html.replace("%PRODUCT_NAME%", () => brand.name.en.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;"))
          .replace("%STORAGE_PREFIX%", () => encodeURIComponent(brand.storagePrefix));
      },
    },
    {
      name: "litzio-document",
      async configureServer(server: ViteDevServer) {
        const htmlPreviews = createHtmlPreviews(LOCAL_FILE_ACCESS, server.config.server.host === "127.0.0.1");
        const resetGuard = new ResetGuard();
        const releaseResetGuard = resetGuard.actor("host");
        const assetSigningKey = randomBytes(32);
        let services: Promise<ReturnType<typeof import("./server/host-services.ts").createHostServices>> | undefined;
        let stopping = false;
        const inFlight = new Set<Promise<unknown>>();
        const track = (pending: Promise<unknown>) => {
          inFlight.add(pending);
          void pending.then(() => inFlight.delete(pending), () => inFlight.delete(pending));
        };
        const hostServices = () => {
          if (stopping) throw new Error("The Host is closing.");
          return services ??= server.ssrLoadModule("/server/host-services.ts").then(mod => mod.createHostServices());
        };
        let shutdown: Promise<void> | undefined;
        const finishClosing = () => shutdown ??= (async () => {
          stopping = true;
          try { await services?.then(host => host.close()); }
          catch (error) { resetGuard.blockAfterFailedShutdown(); throw error; }
          finally {
            // Keep the writer lease until accepted filesystem work settles,
            // including handlers still loading their SSR module at shutdown.
            await Promise.allSettled([...inFlight]);
            releaseResetGuard();
          }
        })();
        server.httpServer?.once("close", () => {
          void finishClosing().catch(() => server.config.logger.error("Host shutdown failed; inspect the reset guard before resetting."));
        });
        const closeServer = server.close.bind(server);
        let closing: Promise<void> | undefined;
        server.close = () => closing ??= (async () => {
          stopping = true;
          try { await closeServer(); }
          catch (error) { resetGuard.blockAfterFailedShutdown(); throw error; }
          await finishClosing();
        })();
        const sampleAvailability = prepareSampleDocuments(fileURLToPath(new URL("./samples", import.meta.url)), fileURLToPath(new URL("../../tmp/sample-native-v1", import.meta.url)));
        server.middlewares.use((req, res, next) => {
          if (htmlPreviews.serve(req, res)) return;
          const requestUrl = req.url ?? "";
          const base = server.config.base;
          const localUrl = requestUrl.startsWith(base) ? `/${requestUrl.slice(base.length)}` : requestUrl;
          const url = localUrl.split("?")[0];
          res.setHeader("X-Frame-Options", "DENY");
          if (!url.startsWith("/api/") && !url.startsWith("/document/")) {
            next();
            return;
          }
          const port = req.socket.localPort;
          const origins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);
          const refusal = !requestOriginAllowed(req, origins, true) ? [403, "Request origin is not allowed."] as const
            : req.method === "OPTIONS" ? [405, "Method not allowed."] as const : requestMethodRefusal(req, url);
          res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
          if (refusal) {
            res.statusCode = refusal[0];
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ error: refusal[1] }));
            return;
          }
          if (url === HTML_PREVIEW_API) {
            track(htmlPreviews.control(req, res, new URLSearchParams(localUrl.split("?")[1])));
            return;
          }
          if (url === "/api/asset") {
            track(server.ssrLoadModule("/server/asset-api.ts").then(mod => mod.handleAssetRequest(req, res, assetSigningKey, LOCAL_FILE_ACCESS)).catch((error: unknown) => {
              res.statusCode = 500;
              res.setHeader("Content-Type", "application/json; charset=utf-8");
              res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
            }));
            return;
          }
          req.url = localUrl;
          track(server.ssrLoadModule("/server/document-api.ts").then(async (mod) => {
            const handle = (mod as { handleDocumentRequest: typeof import("./server/document-api.ts").handleDocumentRequest })
              .handleDocumentRequest;
            return handle(req, res, next, LOCAL_FILE_ACCESS, Infinity, undefined, sampleAvailability, await hostServices());
          }).catch((error: unknown) => {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
          }));
        });
      },
    },
  ],
  server: {
    host: "127.0.0.1",
    // The development UI is same-origin. Vite's default CORS runs before our
    // middleware and also matches the isolated preview's *.localhost origins.
    cors: false,
    port: 5173,
    strictPort: true,
  },
});
