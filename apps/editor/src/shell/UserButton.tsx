import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { UserRound } from "lucide-react";
import type { SignedInUser } from "../../shared/desktop-bridge.ts";
import { Button } from "@/components/ui/button.tsx";
import { Popover, PopoverContent } from "@/components/ui/popover.tsx";
import { Row } from "@/components/ui/row.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip.tsx";
import { i18n } from "../i18n.ts";

function UserMark({ letters, large }: { letters?: string; large?: boolean }) {
  return <span className="user-mark" data-large={large || undefined} data-letters={letters?.length} aria-hidden="true">{letters ?? <UserRound />}</span>;
}

type UserButtonProps = {
  user: SignedInUser;
  letters?: string;
  settingsDisabled: boolean;
  onSettings(returnFocus: HTMLElement): void;
};

export function UserButton({ user, letters, settingsDisabled, onSettings }: UserButtonProps) {
  useTranslation();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // False where the closing action moves focus itself.
  const [returnFocus, setReturnFocus] = useState(true);
  const label = i18n.t("User info");
  const role = [user.title, user.department].filter(Boolean).join(" · ");
  return <Popover open={open} onOpenChange={next => {
    if (next) setReturnFocus(true);
    setOpen(next);
  }}>
    <Tooltip>
      <TooltipTrigger render={<PopoverPrimitive.Trigger render={<Button ref={button} variant="ghost" size="icon-sm" className="user-button"
        aria-label={label} />} />}>
        <UserMark letters={letters} />
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
    <PopoverContent side="bottom" align="start" sideOffset={8}
      finalFocus={returnFocus} className="user-card" aria-label={label}>
      <div className="user-card-person">
        <UserMark letters={letters} large />
        <div>{user.name ? <strong className="type-section-title">{user.name}</strong> : null}{role ? <span className="type-value-name">{role}</span> : null}</div>
      </div>
      <div className="user-card-section">
        {user.email ? <Row kind="fact" label={i18n.t("Email")}><span>{user.email}</span></Row> : null}
        <Row kind="fact" label={i18n.t("User account")}><span>{user.account}</span></Row>
      </div>
      <div className="user-card-section user-card-foot">
        <span className="type-helper">{i18n.t("Windows account information")}</span>
        <Button variant="ghost" size="sm" disabled={settingsDisabled} onClick={() => { setReturnFocus(false); setOpen(false); onSettings(button.current!); }}>{i18n.t("View in Settings")}</Button>
      </div>
    </PopoverContent>
  </Popover>;
}
