import { NotificationSource } from "../components/ui/notification-center.tsx";
import { useTranslation } from "react-i18next";
import type { HostPluginNotification, ViewScreen } from "./view-api.ts";

export function PluginNotificationSource({ items, screens, onOpen }: {
  items: HostPluginNotification[];
  screens: ViewScreen[];
  onOpen(screen: ViewScreen, id: string): void;
}) {
  const { t } = useTranslation();
  return <NotificationSource items={items.map(item => {
    const screen = screens.find(screen => screen.plugin === item.plugin && screen.primary && screen.codeRevision);
    return {
      id: item.occurrence, message: item.message, severity: item.severity, context: item.name,
      autoExpand: item.severity !== "info",
      ...(screen && { actionLabel: t("Open plugin screen"), reveal: () => onOpen(screen, item.id) }),
    };
  })} />;
}
