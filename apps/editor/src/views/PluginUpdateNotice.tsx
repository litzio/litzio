import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { brand } from "../../../../brand.ts";
import { NotificationSource } from "../components/ui/notification-center.tsx";
import type { PluginUpdate } from "./view-api.ts";

const seenKey = (id: string) => `${brand.storagePrefix}.seenPluginUpdate.${id}`;

export function PluginUpdateNotice({ updates, viewing, onOpen }: {
  updates: PluginUpdate[];
  viewing: boolean;
  onOpen(id?: string): void;
}) {
  const { t } = useTranslation();
  const [session, setSession] = useState(new Map<string, string>());
  const unseen = updates.filter(({ id, contentId }) => {
    try { return (session.get(id) ?? localStorage.getItem(seenKey(id))) !== contentId; }
    catch { return session.get(id) !== contentId; }
  });
  useEffect(() => {
    if (!viewing || !unseen.length) return;
    let fallback: Map<string, string> | undefined;
    for (const { id, contentId } of unseen) {
      try {
        localStorage.setItem(seenKey(id), contentId);
        if (session.has(id)) (fallback ??= new Map(session)).delete(id);
      } catch { (fallback ??= new Map(session)).set(id, contentId); }
    }
    if (fallback) setSession(fallback);
  }, [viewing, unseen, session]);

  const first = unseen[0];
  return <NotificationSource items={!viewing && first ? [{
    id: "plugin-updates:" + unseen.map(item => item.id + ":" + item.contentId).sort().join(","),
    severity: "info",
    autoExpand: false,
    message: unseen.length > 1 ? t("{{count}} plugin updates available", { count: unseen.length })
      : first.version ? t("Update available: {{name}} {{version}}", { name: first.name, version: first.version })
      : t("Update available: {{name}}", { name: first.name }),
    actionLabel: t("Manage plugins"),
    reveal: () => onOpen(unseen.length === 1 ? first.id : undefined),
  }] : []} />;
}
