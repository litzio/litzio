import type { EditedSection } from "./edited-section.ts";
import { brand } from "../../../brand.ts";

const key = `${brand.storagePrefix}.recentDocuments.v1`;
const limit = 10;
export interface RecentDocument {
  path: string;
  openedAt: number | null;
  savedAt: number | null;
  sectionNumber?: string;
  section?: string; // Same serialized [level, text] key as heading folding.
}

function validSection(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const pair: unknown = JSON.parse(value);
    return Array.isArray(pair) && pair.length === 2 && Number.isInteger(pair[0]) && pair[0] >= 1 && pair[0] <= 6
      && typeof pair[1] === "string" && JSON.stringify(pair) === value;
  } catch { return false; }
}

function timestamp(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function readRecentDocuments(): RecentDocument[] {
  const entries: RecentDocument[] = [];
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(raw)) return [];
    for (const item of raw) {
      const path = item?.path;
      if (typeof path !== "string" || !path.trim() || entries.some(entry => entry.path === path)) continue;
      const openedAt = timestamp(item.openedAt);
      const savedAt = timestamp(item.savedAt);
      const section = savedAt !== null && validSection(item.section) ? item.section : undefined;
      const number = item.sectionNumber;
      if (openedAt !== null || savedAt !== null) entries.push({
        path, openedAt, savedAt, ...(section ? { section } : {}),
        ...(section && typeof number === "string" && /^\d+(\.\d+){0,5}$/.test(number) ? { sectionNumber: number } : {}),
      });
      if (entries.length === limit) break;
    }
  } catch { /* Missing or malformed preference. */ }
  return entries;
}

const changes = new EventTarget();

export function subscribeRecentDocuments(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) listener();
  };
  changes.addEventListener("change", listener);
  window.addEventListener("storage", onStorage);
  return () => {
    changes.removeEventListener("change", listener);
    window.removeEventListener("storage", onStorage);
  };
}

// Read inside the origin-wide lock. Document operations never wait for preference writes.
async function update(change: (entries: RecentDocument[]) => RecentDocument[]): Promise<void> {
  const write = () => {
    const entries = readRecentDocuments();
    const next = change(entries);
    if (next === entries) return;
    localStorage.setItem(key, JSON.stringify(next));
    changes.dispatchEvent(new Event("change"));
  };
  try {
    if (globalThis.navigator?.locks) await navigator.locks.request(key, write);
    else write();
  } catch { /* Storage or locks unavailable. */ }
}

export function recordRecentDocument(path: string, action: "open" | "save" | "create", editedSection?: EditedSection | null): Promise<void> {
  const now = Date.now();
  return update(entries => {
    const previous = entries.find(entry => entry.path === path);
    const section = action === "create" ? null : editedSection === undefined ? previous : editedSection;
    const entry = {
      ...(section?.section ? { section: section.section } : {}),
      ...(section?.sectionNumber ? { sectionNumber: section.sectionNumber } : {}),
      path,
      openedAt: action === "save" ? previous?.openedAt ?? null : now,
      savedAt: action === "open" ? previous?.savedAt ?? null : now,
    };
    return [entry, ...entries.filter(item => item.path !== path)].slice(0, limit);
  });
}

export function relocateRecentDocument(from: string, to: string): Promise<void> {
  return update(entries => {
    if (from === to || !entries.some(entry => entry.path === from)) return entries;
    return entries.filter(entry => entry.path !== to).map(entry => entry.path === from ? { ...entry, path: to } : entry);
  });
}

export function removeRecentDocument(path: string): Promise<void> {
  return removeRecentDocuments(item => item === path);
}

export function removeRecentDocuments(matches: (path: string) => boolean): Promise<void> {
  return update(entries => {
    const next = entries.filter(entry => !matches(entry.path));
    return next.length === entries.length ? entries : next;
  });
}
