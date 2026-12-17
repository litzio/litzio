type OutsideFolderRevisionInputs = {
  /** Open documents to check now. Each accept keeps the revision acknowledged when the check was made. */
  checks(): { path: string; accept(revision: string | null): void }[];
  inOpenedFolder(path: string): boolean;
  visible(): boolean;
  request(path: string, init: { signal: AbortSignal }): Promise<Response>;
  now?(): number;
};

/**
 * Checks documents outside every opened folder when the window becomes active again.
 * One monitor lives from window mount to dispose(), which cancels the request in flight.
 */
export function createOutsideFolderRevisionMonitor({ checks: current, inOpenedFolder, visible, request, now = () => Date.now() }: OutsideFolderRevisionInputs) {
  const controller = new AbortController();
  let pending = false, lastCheck = -Infinity;
  return {
    async resume(): Promise<void> {
      if (!visible() || pending || now() - lastCheck < 2000) return;
      // Opened-folder checks already ride the Explorer request, including on focus.
      const checks = current().filter(check => !inOpenedFolder(check.path));
      if (!checks.length) return;
      pending = true; lastCheck = now();
      try {
        const query = new URLSearchParams();
        query.set("paths", JSON.stringify(checks.map(check => check.path)));
        const response = await request(`/api/folder-version?${query}`, { signal: controller.signal });
        if (!response.ok) return;
        const { revisions } = await response.json() as { revisions?: { path: string; revision: string | null }[] };
        if (!controller.signal.aborted) for (const check of checks) {
          const result = revisions?.find(item => item.path === check.path);
          if (result) check.accept(result.revision);
        }
      } catch { /* Save's revision check remains the final protection. */ }
      finally { pending = false; }
    },
    dispose(): void { controller.abort(); },
  };
}
