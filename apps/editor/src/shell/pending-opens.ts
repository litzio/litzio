/** A file being opened into a group. `active` is the group's active tab when the request began. */
export type PendingOpen = { readonly group: number; readonly path: string; readonly active: string | null };
export type OpenRequest = PendingOpen & { readonly controller: AbortController };

/**
 * One window's file-open requests, at most one per tab group.
 * The caller makes the request itself and asks isCurrent() after every await before applying a result.
 */
export function createPendingOpens() {
  const requests = new Map<number, OpenRequest>();
  const listeners = new Set<() => void>();
  let snapshot: readonly PendingOpen[] = [];

  function changed(): void {
    snapshot = [...requests.values()].map(({ group, path, active }) => ({ group, path, active }));
    listeners.forEach(listener => listener());
  }
  function abort(group: number): boolean {
    requests.get(group)?.controller.abort();
    return requests.delete(group);
  }
  function cancelWhere(matches: (open: PendingOpen) => boolean): void {
    const cancelled = [...requests.values()].filter(matches);
    cancelled.forEach(({ group }) => abort(group));
    if (cancelled.length) changed();
  }

  return {
    /** Registers a request, cancelling the group's previous one. */
    begin(group: number, path: string, active: string | null): OpenRequest {
      const request = { group, path, active, controller: new AbortController() };
      abort(group);
      requests.set(group, request);
      changed();
      return request;
    },
    /** Whether the request's result can still be applied. */
    isCurrent: (request: OpenRequest): boolean => !request.controller.signal.aborted && requests.get(request.group) === request,
    /** Removes a settled request, unless a later one already took its group. */
    finish(request: OpenRequest): void {
      if (requests.get(request.group) !== request) return;
      requests.delete(request.group);
      changed();
    },
    cancel(group: number): void {
      if (abort(group)) changed();
    },
    cancelWhere,
    /** Cancels requests whose group is gone or has changed its active tab since they began. */
    reconcile(groups: readonly { id: number; active: string | null }[]): void {
      cancelWhere(open => !groups.some(group => group.id === open.group && group.active === open.active));
    },
    /** Cancels everything in progress. The store stays usable, as Strict Mode remounts with the same one. */
    cancelAll: (): void => cancelWhere(() => true),
    getSnapshot: () => snapshot,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
