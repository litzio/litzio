import type { DesktopBridge, SignedInUser } from "../../shared/desktop-bridge.ts";

type DesktopUserState = { user: SignedInUser | null; loading: boolean };
export type DesktopUserStore = { get(): DesktopUserState; subscribe(listener: () => void): () => void };

const empty: DesktopUserState = { user: null, loading: false };
/** A window that never looks the user up. */
export const NO_USER: DesktopUserStore = { get: () => empty, subscribe: () => () => {} };

/** Answers without a directory lookup arrive sooner, so they never show a loading row. */
const LOADING_DELAY_MS = 200;

/** The signed-in user for the user card, the start screen and Settings → About. The Desktop main process owns the lookup and its cache. */
export function createDesktopUser(desktop: DesktopBridge) {
  let state = empty;
  let reading: Promise<void> | undefined;
  const listeners = new Set<() => void>();
  function set(next: DesktopUserState): void {
    state = next;
    listeners.forEach(listener => listener());
  }
  async function lookUp(): Promise<void> {
    const timer = setTimeout(() => set({ user: null, loading: true }), LOADING_DELAY_MS);
    // Without an answer the card and Settings keep showing the account alone.
    const user = await desktop.signedInUser?.().catch(() => null) ?? null;
    clearTimeout(timer);
    reading = undefined;
    if (user || state.loading) set({ user, loading: false });
  }
  return {
    get: () => state,
    /** Call once the window is ready, and when the card or About opens. A found user stays; anything else is asked again. */
    read(): void {
      if (!state.user) reading ??= lookUp();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
