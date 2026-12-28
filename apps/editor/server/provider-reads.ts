import type { AiProvider } from "../shared/assistant.ts";

const PROVIDER_RECHECK_INTERVAL_MS = 3_000;
/**
 * One provider read per provider at a time, with its last result in daemon memory. `healthy` tells a result that
 * stands until something invalidates it (`cache=healthy`) from one a later entry checks again.
 */
export function providerReads<T>(read: (provider: AiProvider, force: boolean) => Promise<T>, healthy: (value: T) => boolean = () => true) {
  const latest = new Map<AiProvider, { value: T; completedAt: number }>();
  const pending = new Map<AiProvider, Promise<T>>();
  const invalidating = new Set<AiProvider>();
  const refresh = (provider: AiProvider, force = true): Promise<T> => {
    const active = pending.get(provider);
    if (active) return active;
    const next = read(provider, force).then(value => {
      if (pending.get(provider) === next) latest.set(provider, { value, completedAt: Date.now() });
      return value;
    }).finally(() => { if (pending.get(provider) === next) pending.delete(provider); });
    pending.set(provider, next);
    return next;
  };
  return {
    /**
     * `prefer`: the last result now and a background check when it is older than the recheck interval. `revalidate`:
     * a result younger than that interval, otherwise a check. `healthy`: a healthy last result however old, otherwise
     * the check in progress or a new one. `current`: the check in progress, otherwise the last result. Without a
     * cache mode: the check in progress or a new one.
     */
    read(provider: AiProvider, cache?: string): Promise<T> {
      const previous = latest.get(provider);
      if (cache === "healthy" && previous && healthy(previous.value)) return Promise.resolve(previous.value);
      if (cache === "current" && (pending.has(provider) || previous)) return pending.get(provider) ?? Promise.resolve(previous!.value);
      const fresh = previous && Date.now() - previous.completedAt < PROVIDER_RECHECK_INTERVAL_MS;
      if (cache === "prefer" && previous) {
        if (!fresh) void refresh(provider, false).catch(() => {});
        return Promise.resolve(previous.value);
      }
      if (cache === "revalidate" && fresh) return pending.get(provider) ?? Promise.resolve(previous.value);
      return refresh(provider, cache !== "prefer" && cache !== "revalidate");
    },
    /** The healthy last result, without starting a check. */
    healthy(provider: AiProvider): T | undefined {
      const previous = latest.get(provider);
      return previous && healthy(previous.value) ? previous.value : undefined;
    },
    pending(provider: AiProvider) { return pending.has(provider); },
    invalidate(provider: AiProvider) {
      if (invalidating.has(provider)) return;
      latest.delete(provider);
      const active = pending.get(provider);
      invalidating.add(provider);
      let replacement: Promise<T>;
      if (active) {
        // Complete the current probe before replacing it. Later readers join the replacement.
        replacement = active.catch(() => {}).then(() => {
          pending.delete(provider);
          return refresh(provider);
        });
        pending.set(provider, replacement);
      } else replacement = refresh(provider);
      void replacement.catch(() => {}).finally(() => invalidating.delete(provider));
    },
    /**
     * A newer check elsewhere says otherwise: a healthy last result is not reused; a read in progress still lands. One
     * that is not healthy stays for those still reading it (`current`), who would otherwise start another check.
     */
    drop(provider: AiProvider) { const previous = latest.get(provider); if (previous && healthy(previous.value)) latest.delete(provider); },
    /** Settings changed what a read means: earlier reads are neither reused nor cached; the next read starts anew. */
    forget(provider: AiProvider) { latest.delete(provider); pending.delete(provider); },
  };
}
