import { useSyncExternalStore } from "react";
import { type TableWrapChange, readTableWrapDefault, readTableWrapDocuments, writeTableWrapPreferences } from "./preferences.ts";

let defaultValue = readTableWrapDefault();
const documents = readTableWrapDocuments();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function publish(change: TableWrapChange, newDefault?: boolean): boolean {
  if (newDefault !== undefined) defaultValue = newDefault;
  // Apply the same edit independently so failed saves stay visible in this window.
  change(documents, defaultValue);
  const saved = writeTableWrapPreferences(change, newDefault);
  for (const listener of listeners) listener();
  return saved;
}
export function useTableWrap(path: string): boolean {
  return useSyncExternalStore(subscribe, () => documents[path] ?? defaultValue);
}
export function useTableWrapDefault(): boolean {
  return useSyncExternalStore(subscribe, () => defaultValue);
}
export function setTableWrap(path: string, value: boolean): boolean {
  return publish((choices, fallback) => {
    if (value === fallback) delete choices[path];
    else choices[path] = value;
  });
}
export function setTableWrapDefault(value: boolean): boolean {
  return publish(choices => {
    for (const [path, choice] of Object.entries(choices)) {
      if (choice === value) delete choices[path];
    }
  }, value);
}
export function relocateTableWrap(previous: string, next: string): void {
  publish((choices, fallback) => {
    const choice = choices[previous];
    delete choices[previous];
    delete choices[next];
    if (choice !== undefined && choice !== fallback) choices[next] = choice;
  });
}
