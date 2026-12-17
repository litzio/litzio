/** A media query as an external store. It reads as not matching where matchMedia is unavailable (Node). */
export function mediaQueryStore(media: string) {
  let list: MediaQueryList | undefined;
  const query = () => list ??= globalThis.matchMedia?.(media);
  return {
    get: () => query()?.matches ?? false,
    subscribe(listener: () => void) {
      const target = query();
      target?.addEventListener("change", listener);
      return () => target?.removeEventListener("change", listener);
    },
  };
}

export const narrowWindow = mediaQueryStore("(max-width: 64rem)");
