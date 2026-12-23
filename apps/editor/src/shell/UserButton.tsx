import { useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { CircleAlert, ExternalLink, Power, UserRound } from "lucide-react";
import type { SignedInUser } from "../../shared/desktop-bridge.ts";
import { Button } from "@/components/ui/button.tsx";
import { Popover, PopoverContent } from "@/components/ui/popover.tsx";
import { Row } from "@/components/ui/row.tsx";
import { Status } from "@/components/ui/status.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip.tsx";
import { HostStatus, hostStatus } from "../components/HostStatus.tsx";
import { desktopConnection } from "../desktop-connection.ts";
import { hostConnection } from "../host-client.ts";
import { i18n } from "../i18n.ts";
import type { DaemonActions } from "./DesktopDaemon.tsx";
import { NO_USER, type DesktopUserStore } from "./desktop-user.ts";
import { useUserMark } from "./user-mark.ts";

/** Letters of the user's name, or a person where there are none or the user chose it. */
function UserMark({ user, large }: { user: SignedInUser | null; large?: boolean }) {
  const mark = useUserMark();
  const letters = mark === "person" ? undefined : user?.initials?.[mark];
  return <span className="user-mark" data-large={large || undefined} data-letters={letters?.length} aria-hidden="true">{letters ?? <UserRound />}</span>;
}

/** The start screen names the signed-in user, unless they chose the person icon. */
export function StartUser({ user: store = NO_USER }: { user?: DesktopUserStore }) {
  const { user } = useSyncExternalStore(store.subscribe, store.get, store.get);
  const mark = useUserMark();
  const name = [user?.name, user?.title].filter(Boolean).join(" ");
  if (mark === "person" || !name && !user?.department) return null;
  return <div className="document-start-user" data-testid="start-user">
    <UserMark user={user} />
    <div>
      {name ? <span className="type-body">{name}</span> : null}
      {user?.department ? <span className="type-helper">{user.department}</span> : null}
    </div>
  </div>;
}

type UserButtonProps = {
  user?: DesktopUserStore & { read(): void };
  /** Desktop only. The browser Editor shows the connection without acting on it. */
  daemon?: DaemonActions;
  tabIndex: number;
  settingsDisabled?: boolean;
  onSettings?(returnFocus: HTMLElement): void;
};

/** The Activity bar's last item: who uses the app and the background service connection, with their actions in a card. */
export function UserButton({ user: store, daemon, tabIndex, settingsDisabled, onSettings }: UserButtonProps) {
  useTranslation();
  const source = store ?? NO_USER;
  const { user, loading } = useSyncExternalStore(source.subscribe, source.get, source.get);
  const connection = useSyncExternalStore(desktopConnection.subscribe, desktopConnection.get, desktopConnection.get);
  useSyncExternalStore(hostConnection.subscribe, hostConnection.snapshot, hostConnection.snapshot);
  const host = hostConnection.get();
  // Desktop finds the service before the window observes it as a Host.
  const runtime = !daemon || connection.phase === "connected" ? host
    : { state: connection.phase, failure: host.failure };
  const { label: status, tone } = hostStatus(runtime);
  const button = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // False where the closing action moves focus itself.
  const [returnFocus, setReturnFocus] = useState(true);
  const close = (focusButton: boolean) => { setReturnFocus(focusButton); setOpen(false); };
  const reconnect = async () => {
    const connected = await daemon!.reconnect();
    const stillOpen = !!card.current;
    // The button leaves with the problem, so the card keeps the focus.
    if (connected) { if (stillOpen) card.current?.focus(); return; }
    if (stillOpen) close(false);
    daemon!.showProblem(stillOpen);
  };
  const label = i18n.t("User info") + (tone === "error" || tone === "warning" ? ` — ${status}` : "");
  const runAs = host.state === "connected" ? host.identity?.runAs : undefined;
  const role = [user?.title, user?.department].filter(Boolean).join(" · ");
  return <Popover open={open} onOpenChange={next => {
    if (next) { store?.read(); setReturnFocus(true); }
    setOpen(next);
  }}>
    <Tooltip>
      <TooltipTrigger render={<PopoverPrimitive.Trigger render={<Button ref={button} variant="ghost" size="icon-sm" className="user-button" data-activity-id="user"
        aria-label={label} tabIndex={tabIndex} />} />}>
        <UserMark user={user} />
        <span className="activity-bar-status" data-tone={tone} aria-hidden="true">{tone === "error" ? <CircleAlert /> : null}</span>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
    {/* The bar's bottom group ends with this button and spans the bar, so the card clears the bar. */}
    <PopoverContent ref={card} side="right" align="end" sideOffset={8} anchor={() => button.current?.closest(".activity-bar-group") ?? button.current}
      finalFocus={returnFocus} className="user-card" aria-label={i18n.t("User info")}>
      {user ? <>
        {user.name || role ? <div className="user-card-person">
          <UserMark user={user} large />
          <div>{user.name ? <strong className="type-section-title">{user.name}</strong> : null}{role ? <span className="type-value-name">{role}</span> : null}</div>
        </div> : null}
        <div className="user-card-section">
          {user.email ? <Row kind="fact" label={i18n.t("Email")}><span>{user.email}</span></Row> : null}
          <Row kind="fact" label={i18n.t("User account")}><span>{user.account}</span></Row>
        </div>
      </> : <div className="user-card-person">
        <UserMark user={null} large />
        <div>{loading ? <span role="status"><Status variant="plain" tone="progress" label={i18n.t("Loading…")} /></span> : null}
          {runAs ? <><span className="type-value-name">{i18n.t("Run as")}</span><span className="type-body">{runAs}</span></>
            : <span className="type-value-name">{i18n.t("The account cannot be determined.")}</span>}</div>
      </div>}
      <div className="user-card-section">
        <Row kind="fact" label={i18n.t("Background service")}>
          <HostStatus runtime={runtime} showDetails={false} />
        </Row>
        {daemon && (tone === "error" || connection.phase === "connecting") ? <Button variant="outline" size="sm" disabled={connection.phase === "connecting"} focusableWhenDisabled
          onClick={() => { void reconnect(); }}>{i18n.t("Reconnect")}</Button> : null}
      </div>
      {daemon ? <div className="user-card-section user-card-actions">
        <Button variant="ghost" size="sm" onClick={() => { close(true); daemon.openInBrowser(); }}><ExternalLink aria-hidden="true" />{i18n.t("Open in browser")}</Button>
        <Button variant="ghost" size="sm" onClick={() => { close(true); daemon.stop(); }}><Power aria-hidden="true" />{i18n.t("Stop daemon")}</Button>
      </div> : null}
      {onSettings ? <div className="user-card-section user-card-foot">
        {user ? <span className="type-helper">{i18n.t("Windows account information")}</span> : null}
        <Button variant="ghost" size="sm" disabled={settingsDisabled} onClick={() => { close(false); onSettings(button.current!); }}>{i18n.t("View in Settings")}</Button>
      </div> : null}
    </PopoverContent>
  </Popover>;
}
