import { useEffect, useState, useSyncExternalStore } from "react";
import { createPendingOpens } from "./pending-opens.ts";

/** This window's pending file opens. They are cancelled when their tab group changes or the window closes. */
export function usePendingOpens(navigation: { groups: readonly { id: number; active: string | null }[] }) {
  const [opens] = useState(createPendingOpens);
  const pending = useSyncExternalStore(opens.subscribe, opens.getSnapshot, opens.getSnapshot);
  useEffect(() => opens.cancelAll, [opens]);
  useEffect(() => opens.reconcile(navigation.groups), [opens, navigation]);
  return { opens, pending };
}
