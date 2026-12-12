import { lstatSync, readdirSync, unlinkSync, utimesSync } from "node:fs";
import path from "node:path";

// Only direct regular files in a source hash directory. Never follow a junction
// or take a deletion target from manifest contents.
const generated = /^([a-f0-9]{32}-[a-f0-9]{32})(?:\.json|-[a-f0-9]{8}-[a-f0-9]{3}(?:\.(?:part|pending)|-[1-9]\d*\.parquet))$/;
export const regular = (file: string) => lstatSync(file, { throwIfNoEntry: false })?.isFile();
export const folder = (dir: string) => lstatSync(dir, { throwIfNoEntry: false })?.isDirectory();

export function seriesFiles(dir: string) {
  if (!folder(dir)) return [];
  return readdirSync(dir).flatMap(name => {
    const key = generated.exec(name)?.[1];
    const file = path.join(dir, name);
    const stat = key && lstatSync(file, { throwIfNoEntry: false });
    return stat && stat.isFile() ? [{ name, file, stat, manifest: path.join(dir, key + ".json") }] : [];
  });
}

type Entry = { manifest: string; files: string[]; bytes: number; used: number };

export function seriesStorage(root: string, converting: (manifest: string) => boolean) {
  const configured = Number(process.env.LITZIO_TIMESERIES_CACHE_BYTES);
  const maxBytes = Number.isSafeInteger(configured) && configured > 0 ? configured : 10 * 2 ** 30;
  const readers = new Map<string, number>();
  const failed = new Map<string, Set<string>>();
  const busy = (manifest: string) => readers.has(manifest) || converting(manifest);
  let retry = false;
  let clock = 0;

  function inventory(source?: string) {
    const entries = new Map<string, Entry>();
    function entry(manifest: string) {
      let item = entries.get(manifest);
      if (!item) {
        item = { manifest, files: [], bytes: 0, used: 0 };
        entries.set(manifest, item);
      }
      return item;
    }
    if (folder(root)) {
      for (const name of source ? [source] : readdirSync(root)) {
        if (!/^[a-f0-9]{32}$/.test(name)) continue;
        for (const { file, manifest, stat } of seriesFiles(path.join(root, name))) {
          const item = entry(manifest);
          item.files.push(file);
          item.bytes += stat.size;
          if (file === manifest) item.used = stat.mtimeMs;
        }
      }
    }
    // A conversion can be waiting for DuckDB before writing its first part.
    for (const manifest of readers.keys()) {
      if (!source || path.basename(path.dirname(manifest)) === source) entry(manifest);
    }
    return [...entries.values()];
  }

  function remove(item: Entry) {
    for (const file of item.files) unlinkSync(file);
  }

  function trim(newest?: string) {
    try {
      if (newest) touch(newest);
      const items = inventory().sort((a, b) => a.used - b.used);
      let bytes = items.reduce((sum, item) => sum + item.bytes, 0);
      const keep = newest ?? items.at(-1)?.manifest;
      retry = false;
      for (const item of items) {
        if (bytes <= maxBytes) break;
        if (item.used && item.manifest === keep) continue;
        if (busy(item.manifest)) { retry = true; continue; }
        remove(item);
        bytes -= item.bytes;
      }
    } catch {
      // Maintenance must not prevent Host startup or invalidate a successful conversion.
      console.warn("Could not trim the time series cache.");
    }
  }

  function discard(manifest: string, id: string) {
    const ids = failed.get(manifest) ?? new Set<string>();
    ids.add(id);
    failed.set(manifest, ids);
    if (!readers.has(manifest)) sweepFailed(manifest);
  }

  function sweepFailed(manifest: string) {
    const ids = failed.get(manifest);
    if (!ids) return;
    failed.delete(manifest);
    try {
      if (!folder(root)) return;
      for (const { name, file } of seriesFiles(path.dirname(manifest))) {
        if ([...ids].some(id => name.startsWith(id))) unlinkSync(file);
      }
    } catch {
      console.warn("Could not discard failed time series conversion.");
    }
  }

  function touch(manifest: string) {
    clock = Math.max(Date.now(), clock + 1);
    utimesSync(manifest, clock / 1000, clock / 1000);
  }

  trim();
  return {
    busy, trim, discard, touch,
    acquire(manifest: string) {
      readers.set(manifest, (readers.get(manifest) ?? 0) + 1);
      return () => {
        const count = readers.get(manifest)! - 1;
        if (count) readers.set(manifest, count);
        else readers.delete(manifest);
        if (!count) sweepFailed(manifest);
        if (!count && retry) trim();
      };
    },
    info() {
      const items = inventory();
      return { entries: items.length, bytes: items.reduce((sum, item) => sum + item.bytes, 0), maxBytes };
    },
    clear(source?: string) {
      let removed = 0, skipped = 0;
      for (const item of inventory(source)) {
        if (busy(item.manifest)) { skipped++; continue; }
        remove(item);
        removed++;
      }
      return { removed, skipped };
    },
  };
}
