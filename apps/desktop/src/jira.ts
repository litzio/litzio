import { confirmedConnection, jiraAccount, jiraBaseUrl } from "../../editor/shared/account-connections.ts";
import type { DesktopBridge } from "../../editor/shared/desktop-bridge.ts";

type LoginWindow = { close(): void; closed: Promise<void> };

/** Only the session and local daemon see credentials. Renderer receives projected account information. */
export function jiraConnection(send: typeof fetch, open: (baseUrl: string) => LoginWindow,
  save: (input: unknown) => Promise<unknown>): NonNullable<DesktopBridge["jira"]> {
  let consent: { baseUrl: string; id: string; accountName: string } | undefined;
  let login: AbortController | undefined;
  const myself = async (baseUrl: string, signal: AbortSignal) => {
    const result = await send(baseUrl + "/rest/api/2/myself", { credentials: "include", cache: "no-store",
      redirect: "manual", headers: { Accept: "application/json" }, signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]) });
    if (result.status === 200) return jiraAccount(await result.json().catch(() => undefined));
    await result.body?.cancel();
  };
  return {
    cancel() { login?.abort(); consent = undefined; },
    async login(server) {
      login?.abort();
      consent = undefined;
      const baseUrl = jiraBaseUrl(server);
      if (!baseUrl) return;
      const abort = login = new AbortController();
      const { signal } = abort;
      // Electron can reject manual redirects during SSO. Keep polling until signed in or cancelled.
      const probe = () => myself(baseUrl, signal).catch(() => {
        signal.throwIfAborted();
        return undefined;
      });
      let window: LoginWindow | undefined;
      try {
        let account = await probe();
        signal.throwIfAborted();
        if (!account) {
          window = open(baseUrl);
          void window.closed.then(() => abort.abort());
          while (!account) {
            await new Promise<void>(resolve => setTimeout(resolve, 1000));
            signal.throwIfAborted();
            account = await probe();
          }
        }
        signal.throwIfAborted();
        consent = { baseUrl, ...account };
        return { accountName: account.accountName, baseUrl };
      } catch { return; }
      finally { if (login === abort) login = undefined; window?.close(); }
    },
    async issue(input) {
      const approved = consent;
      consent = undefined;
      if (!approved || !input || Object.keys(input).some(key => !["name", "expirationDuration", "revision", "baseUrl"].includes(key)) ||
          approved.baseUrl !== input.baseUrl || typeof input.name !== "string" || !input.name.trim() ||
          ![90, 180, 365].includes(input.expirationDuration) ||
          !(input.revision === null || typeof input.revision === "string" && /^[\da-f-]{36}$/i.test(input.revision))) return;
      const { baseUrl, name, expirationDuration, revision } = input;
      try {
        if ((await myself(baseUrl, new AbortController().signal))?.id !== approved.id) return;
        // Calendar days keep the local expiration date correct across daylight saving changes.
        const expires = new Date();
        expires.setDate(expires.getDate() + expirationDuration);
        const response = await send(baseUrl + "/rest/pat/latest/tokens", { method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json", "X-Atlassian-Token": "no-check" },
          body: JSON.stringify({ name, expirationDuration }), redirect: "error", signal: AbortSignal.timeout(8000) });
        if (!response.ok) return;
        const { id, rawToken } = await response.json();
        if (typeof rawToken !== "string" || !rawToken || !(typeof id === "string" || Number.isSafeInteger(id)) ||
            !/^[a-zA-Z0-9_-]+$/.test(String(id))) return;
        const result = await save({ action: "register", baseUrl, revision, accountId: approved.id, pat: rawToken, tokenId: String(id),
          tokenName: name, expiresAt: expires.getTime() });
        const connection = confirmedConnection(result, "register");
        if (connection?.baseUrl === baseUrl && !JSON.stringify(connection).includes(rawToken)) return connection;
      } catch { /* Do not pass remote or RPC errors through Electron IPC. */ }
    },
  };
}
