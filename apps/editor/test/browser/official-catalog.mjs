import { readFile } from "node:fs/promises";
import path from "node:path";

// Serve fixture catalog bytes at the build's official address inside the owning Host.
export function serveOfficialCatalog(base, directory) {
  const fetch = globalThis.fetch;
  globalThis.fetch = async (input, options) => {
    const url = String(input);
    if (!base || !url.startsWith(base)) return fetch(input, options);
    const file = url.slice(base.length);
    if (!/^(?:plugins(?:\.extensions)?\.json|[a-z0-9.-]+\.(?:litzio-plugin\.tgz|about\.json))$/.test(file)) return new Response(null, { status: 404 });
    try {
      const bytes = await readFile(path.join(directory, file), { signal: options?.signal ?? undefined });
      return new Response(new Uint8Array(bytes), { headers: { "Content-Length": String(bytes.length) } });
    } catch (error) {
      if (error.code === "ENOENT") return new Response(null, { status: 404 });
      throw error;
    }
  };
}

const { LITZIO_BROWSER_OFFICIAL_URL: base, LITZIO_BROWSER_OFFICIAL_CATALOG: directory } = process.env;
if (base && directory) serveOfficialCatalog(base, directory);
