import { useSyncExternalStore } from "react";
import { readUserMark, USER_MARK_KEY, writeUserMark, type UserMark } from "../preferences.ts";

let mark = readUserMark();
const listeners = new Set<() => void>();
const publish = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const get = () => mark;

if (typeof window !== "undefined") window.addEventListener("storage", event => {
  if (event.storageArea !== window.localStorage || (event.key !== null && event.key !== USER_MARK_KEY)) return;
  mark = readUserMark();
  publish();
});

export function useUserMark(): UserMark { return useSyncExternalStore(subscribe, get, get); }

/** The live choice applies even when it cannot be saved; returns whether it was. */
export function setUserMark(next: UserMark): boolean {
  mark = next;
  publish();
  return writeUserMark(next);
}
