import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import { brand } from "../../../../brand.ts";
import { CONNECTIONS_API, confirmedConnection, jiraBaseUrl, type ConnectionAction, type AccountConnection } from "../../shared/account-connections.ts";
import type { DesktopBridge } from "../../shared/desktop-bridge.ts";
import { daysUntil, formatDate, formatDateTime } from "../format-time.ts";
import { useHostClient } from "../host-context.tsx";
import { usePlugins } from "../plugin-state.ts";
import { useHostScreens } from "../views/view-screens.ts";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { SettingsSelect } from "../components/ui/settings.tsx";
import { Row, Section, SectionCard } from "../components/ui/row.tsx";
import { Status } from "../components/ui/status.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip.tsx";
import { DangerConfirmation } from "../components/ui/danger-confirmation.tsx";
import { WithFieldError } from "../ui/primitives.tsx";
import jiraLogo from "./jira-logo.svg";
import { SettingsCategoryHeader } from "./SettingsCategoryHeader.tsx";

type Page = "list" | "login" | "consent" | "pat" | "detail";
type Field = "url" | "pat" | "name" | "action";

export function AccountSettings({ jira, target, onConnected, onOpenPlugin, tip }: {
  jira?: DesktopBridge["jira"]; target?: { connect?: boolean }; onConnected?(): void;
  onOpenPlugin?(id: string): void; tip(label: string, text: string): ReactNode;
}) {
  const { t } = useTranslation();
  const client = useHostClient();
  const [page, setPage] = useState<Page>("list");
  const [connection, setConnection] = useState<AccountConnection>();
  const [server, setServer] = useState("");
  const [pat, setPat] = useState("");
  const [name, setName] = useState<string>(brand.name.en);
  const [days, setDays] = useState("90");
  const [account, setAccount] = useState("");
  const [problem, setProblem] = useState<{ field: Field; message: string }>();
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const disconnect = useRef<HTMLButtonElement>(null);
  const sequence = useRef(0);
  const id = useId();
  const { plugins } = usePlugins(page === "detail");
  const users = plugins.filter(plugin => plugin.connections?.some(item => item.service === "jira"));
  const screens = useHostScreens(client);
  const linked = connection?.configured;
  const { issued, login: accountLogin, email, tokenName, expiresAt, checkedAt } = connection?.details ?? {};
  const daysLeft = expiresAt === undefined ? undefined : daysUntil(new Date(expiresAt));
  const lapsed = daysLeft !== undefined && daysLeft < 0;
  const expiring = daysLeft !== undefined && daysLeft <= 14;
  const expired = connection?.status === "needs_reauth" || lapsed;
  const first = jira ? "login" : "pat";
  const problemFor = (field: Field) => problem?.field === field && problem.message;
  function go(next: Page) {
    ++sequence.current;
    if (page === "login" || page === "consent") jira?.cancel();
    setBusy(false); setChecked(false); setProblem(undefined); setConfirm(false); setPat(""); setPage(next);
  }
  function fail(field: Field, message: string) {
    setProblem({ field, message });
    document.getElementById(id + field)?.focus();
  }
  async function run(action: ConnectionAction | "login" | "issue") {
    const current = ++sequence.current;
    const baseUrl = jiraBaseUrl(server.trim());
    const registration = action === "register" || action === "issue";
    if ((registration || action === "login") && !baseUrl) return fail("url", t("Enter an http:// or https:// address."));
    if (action === "register" && !pat.trim()) return fail("pat", t("Enter a PAT."));
    if (action === "issue" && !name.trim()) return fail("name", t("Enter a token name."));
    setProblem(undefined); setBusy(true); setChecked(false);
    const revision = connection?.revision ?? null;
    try {
      if (action === "login") {
        const result = await jira!.login(baseUrl!);
        if (sequence.current !== current) return;
        if (!result || result.baseUrl !== baseUrl || !result.accountName) return fail("action", t("Jira sign-in did not finish. Try again or enter a PAT."));
        setAccount(result.accountName); setServer(result.baseUrl); setPage("consent");
        return;
      }
      let next: AccountConnection | undefined;
      if (action === "issue") {
        next = await jira!.issue({ baseUrl: baseUrl!, name: name.trim(), expirationDuration: Number(days), revision });
      } else {
        const body = action === "status" ? { action } : action === "register" ? { action, revision, baseUrl, pat: pat.trim() } : { action, revision };
        const response = await client.request(CONNECTIONS_API, { method: "POST", redirect: "error",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const result = await response.json();
        if (sequence.current !== current) return;
        if (result?.receipt?.outcome === "failure" && action === "register")
          return result.code === "connection_expired" ? fail("pat", t("Check the server address and PAT."))
            : fail("action", t("Could not connect. Check the server and Windows secret store."));
        if (response.ok) next = confirmedConnection(result, action);
      }
      if (sequence.current !== current) return;
      if (!next || registration && (next.status !== "connected" || next.baseUrl !== baseUrl)) throw Error();
      setConnection(next); setServer(next.baseUrl ?? "");
      if (action === "check") setChecked(next.status === "connected");
      else if (action === "status") setPage(target?.connect ? next.configured ? "detail" : first : "list");
      else {
        go("list");
        if (registration && target) onConnected?.();
      }
    } catch {
      if (sequence.current === current) fail("action", action === "status" ? t("Could not load account connections.")
        : action === "issue" ? t("Could not confirm token creation or storage. Check Jira tokens and reopen Account connections.")
        : t("Could not confirm the change. Reopen Account connections to check."));
    } finally { if (sequence.current === current) setBusy(false); }
  }
  useEffect(() => {
    void run("status");
    return () => { ++sequence.current; jira?.cancel(); };
  }, [client, jira]);

  const logo = <img src={jiraLogo} width={20} height={20} className="shrink-0" alt="" aria-hidden="true" />;
  const badge = <Status variant="plain" tone={expired ? "warning" : linked ? "ok" : "neutral"}
    label={expired ? t("Reauthentication required") : linked ? t("Connected") : t("Not connected")} />;
  const listBadge = expiring && !expired ? <Status variant="plain" tone="warning"
    label={daysLeft ? t("Expires in {{count}} days", { count: daysLeft }) : t("Expires today")} /> : badge;
  const unknown = t("Unable to check");
  const identity = [accountLogin, email].filter(Boolean).join(" · ");
  const date = expiresAt !== undefined && formatDate(new Date(expiresAt));
  const expiration = !date ? unknown : lapsed ? t("Expired {{date}}", { date })
    : daysLeft ? t("{{date}} ({{count}} days left)", { date, count: daysLeft }) : t("{{date}} (expires today)", { date });
  const login = jira && <Button disabled={busy} variant={expired ? "default" : "outline"} onClick={() => go("login")}>{t("Sign in again")}</Button>;
  const change = <Button disabled={busy} variant={!jira && expired ? "default" : "outline"} onClick={() => go("pat")}>{t("Change PAT")}</Button>;
  const title = page === "list" ? t("Account connections") : page === "detail" ? "Jira" : page === "consent" ? t("Create a personal access token")
    : page === "pat" && linked ? t("Change PAT") : t("Connect Jira");
  const consent = page === "consent";
  const back = consent ? "login" : linked && page !== "detail" ? "detail" : "list";
  const note = t("Removing a plugin keeps your connection. Installed Jira plugins can use it immediately.");
  const field = (key: Exclude<Field, "action">, label: string, value: string, update: (value: string) => void) =>
    <Row label={<label htmlFor={id + key}>{label}</label>}>
      <WithFieldError error={problemFor(key)}>
        <Input id={id + key} type={key === "pat" ? "password" : "text"} value={value} autoComplete="off" spellCheck={false}
          placeholder={key === "url" ? "https://jira.example.com" : undefined} disabled={busy}
          onChange={event => { setProblem(undefined); update(event.target.value); }} />
      </WithFieldError>
    </Row>;
  return <>
    <SettingsCategoryHeader category="connections" title={page === "list" ? title : <span className="flex items-center gap-2">{logo}{title}</span>}
      details={page === "list" && tip(t("Account connection details"), note)}
      back={page !== "list" ? { disabled: busy && page !== "login", label: consent ? t("Connect Jira") : back === "detail" ? "Jira" : t("Account connections"), onBack: () => { if (!consent) setServer(connection?.baseUrl ?? ""); go(back); } } : undefined} />
    <div className="account-settings">
      {!connection ? problem ? <WithFieldError action error={problem.message}><Button variant="outline" onClick={() => void run("status")}>{t("Retry")}</Button></WithFieldError>
        : <Status variant="plain" tone="progress" label={t("Loading…")} />
      : page === "list" ? <SectionCard>
        <Row label={<span className="flex items-center gap-2">{logo}Jira {listBadge}</span>}
          description={linked ? connection.baseUrl + " · " + connection.accountName : "Server / Data Center"}>
          {expired && <>{login}{change}</>}
          {linked ? <Button variant="ghost" onClick={() => go("detail")}>{t("Account details")}<ChevronRight /></Button>
            : <Button variant="outline" onClick={() => go(first)}>{t("Connect")}</Button>}
        </Row>
      </SectionCard> : page === "detail" ? <>
        <SectionCard>
          <Row label={connection.accountName} description={connection.baseUrl}>{badge}</Row>
          {/* A connection check can change this value, so it always keeps one line. */}
          <Row kind="fact" label={t("User account")}>{identity ? <Tooltip>
            <TooltipTrigger render={<span tabIndex={0} className="min-w-0 truncate rounded-sm focus-visible:outline-2 focus-visible:outline-ring" />}>{identity}</TooltipTrigger>
            <TooltipContent className="wrap-anywhere">{identity}</TooltipContent>
          </Tooltip> : unknown}</Row>
          <Row kind="fact" label={t("Token expiration")}><span className={expiring ? "account-expiring" : undefined}>{expiration}</span></Row>
          <Row kind="fact" label={t("Connection method")}>{!issued ? t("PAT entered manually") : tokenName
            ? t("Issued at sign-in · Token name {{name}}", { name: tokenName }) : t("Issued at sign-in")}</Row>
          <Row kind="fact" label={t("Last checked")}>{checkedAt === undefined ? unknown : formatDateTime(new Date(checkedAt))}</Row>
        </SectionCard>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <WithFieldError action error={!confirm && problemFor("action")}><Button variant="outline" disabled={busy} onClick={() => void run("check")}>{t("Check connection")}</Button></WithFieldError>
          {login}{change}
          <Button ref={disconnect} variant="destructive" disabled={busy} onClick={() => { setProblem(undefined); setConfirm(true); }}>{t("Disconnect")}</Button>
        </div>
        <div role="status" className="account-result type-helper">
          {busy && !confirm ? t("Checking Jira connection…") : lapsed ? jira ? t("The PAT expired. Sign in again to issue a new token.") : t("The PAT expired. Replace it with a new PAT.")
            : expired ? t("The PAT expired or Jira rejected authentication.") : checked ? t("Jira connection verified.") : ""}
        </div>
        {!!users.length && <Section title={t("Plugins using this connection")}>{users.map(plugin =>
          <Row key={plugin.id} label={plugin.name ?? plugin.id}>
            <Button variant="outline" disabled={!onOpenPlugin || !screens.some(screen => screen.primary && screen.plugin === plugin.id)}
              onClick={() => onOpenPlugin?.(plugin.id)}>{t("Open")}</Button>
          </Row>)}</Section>}
        {confirm && <DangerConfirmation title={t("Disconnect Jira?")} action={t("Disconnect")} returnFocus={disconnect}
          description={t("Disconnecting {{account}} stops plugins from using this account.", { account: connection.accountName ?? "Jira" })}
          pending={busy} error={problem?.message ?? ""} onConfirm={() => void run("disconnect")} onClose={() => { setConfirm(false); setProblem(undefined); }} />}
      </> : <form onSubmit={event => { event.preventDefault(); if (!busy) void run(consent ? "issue" : page === "login" ? "login" : "register"); }}>
        <SectionCard>
          {consent ? <>
            <Row label={account} description={server}><Status variant="plain" tone="ok" label={t("Signed in")} /></Row>
            {field("name", t("Token name"), name, setName)}
            <SettingsSelect label={t("Valid for")} value={days} disabled={busy} onChange={setDays}
              options={["90", "180", "365"].map(value => ({ value, label: t("{{days}} days", { days: value }) }))} />
          </> : <>
            {field("url", t("Server address"), server, setServer)}
            {page === "pat" && field("pat", t("Personal access token (PAT)"), pat, setPat)}
          </>}
        </SectionCard>
        <div className="mt-3 flex items-center gap-2 type-helper">
          {consent ? <>{t("{{app}} will create a PAT for this account and store it on this PC.", { app: brand.name.en })}
            {tip(t("Account connection details"), t("The signed-in session creates the token. Windows DPAPI protects it. If your server restricts token creation, enter a PAT manually."))}</>
            : jira ? t("Supports Jira Server and Data Center.") : t("Use a PAT in a browser. Sign-in is available in the desktop app.")}
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {jira && <Button type="button" variant="ghost" disabled={busy} onClick={() => go(page === "pat" ? "login" : "pat")}>
            {page === "pat" ? t("Switch to sign-in") : t("Enter PAT manually")}</Button>}
          <WithFieldError action error={problemFor("action")}><Button type="submit" disabled={busy}>
            {consent ? t("Create token and connect") : page === "login" ? t("Sign in to connect") : t("Connect")}
          </Button></WithFieldError>
        </div>
        <div className="account-result type-helper" role="status">{busy && (page === "login" ? t("Waiting for Jira sign-in…") : t("Saving connection…"))}</div>
      </form>}
    </div>
  </>;
}
