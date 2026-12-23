export type Emphasis = ReturnType<typeof createEmphasis>;

/**
 * The signal whose name is pointed at or focused. Only the plots subscribe, so moving across names
 * does not render the graph headers and the table again.
 */
export function createEmphasis() {
  let name: string | undefined;
  const listeners = new Set<() => void>();
  return {
    get: () => name,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** Reads the current state from the page, because a removed element reports neither leaving nor blur. */
    update(root: HTMLElement) {
      const element = root.querySelector<HTMLElement>("[data-signal]:hover")
        ?? root.querySelector<HTMLElement>("[data-signal]:is(:focus-visible, :has(:focus-visible))");
      const next = element?.dataset.signal;
      if (next === name) return;
      name = next;
      for (const listener of listeners) listener();
    },
  };
}
