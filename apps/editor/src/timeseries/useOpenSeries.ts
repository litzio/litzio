import { useRef } from "react";
import { getHostClient, type HostClient } from "../host-client.ts";
import type { TabPlacement } from "../document-tabs.ts";
import type { ViewTab } from "../views/view-page.ts";
import { inspect as seriesInfo, QueryError } from "./api.ts";
import { problem as seriesProblem } from "./useSeries.ts";

export function useOpenSeries({ disabled, latestViewTabs, activate, create, fail }: {
  disabled: boolean;
  latestViewTabs: React.RefObject<ViewTab[]>;
  activate(id: string, placement?: TabPlacement): void;
  create(client: HostClient, root: string, path: string, initial: Awaited<ReturnType<typeof seriesInfo>>): string;
  fail(message: string): void;
}) {
  const openingSeries = useRef(new Set<string>());
  async function openSeries(path: string, root: string, client: HostClient, placement?: TabPlacement, fallback?: () => void) {
    if (disabled || openingSeries.current.has(path)) return;
    const existing = latestViewTabs.current.find(tab => tab.series?.path === path && tab.client === client);
    if (existing) {
      activate(existing.id, placement);
      return;
    }
    openingSeries.current.add(path);
    try {
      const initial = await seriesInfo({ client, path });
      if (client !== getHostClient()) return;
      activate(create(client, root, path, initial), placement);
    } catch (error) {
      if (fallback && error instanceof QueryError && ["csv", "time"].includes(error.code)) fallback();
      else fail(seriesProblem(error));
    } finally { openingSeries.current.delete(path); }
  }

  return openSeries;
}
