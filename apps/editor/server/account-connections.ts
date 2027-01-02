import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { PluginPublicError, type ConnectionStatus, type ConnectionResponse } from "@litzio/plugin-sdk";
import { isMoment, jiraAccount, jiraBaseUrl, type AccountConnection, type ConnectionDetails } from "../shared/account-connections.ts";
import { WindowsPluginSecretStore, type PluginSecretStore } from "./plugins/secret-store.ts";
import { safePluginValue, assertNoPluginSecrets } from "./plugins/secret-redaction.ts";

const baseUrl = z.string().refine(value => jiraBaseUrl(value) === value);
const tokenId = z.string().regex(/^[a-zA-Z0-9_-]+$/).optional();
const revision = z.string().uuid();
const text = z.string().trim().min(1);
const moment = z.number().refine(isMoment).optional();
const issued = { tokenId, tokenName: text.optional(), expiresAt: moment };
const metadata = z.strictObject({ baseUrl, ...issued, revision, accountName: text, status: z.enum(["connected", "needs_reauth"]),
  login: text.optional(), email: text.optional(), checkedAt: moment });
type Stored = z.infer<typeof metadata>;
const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("status") }),
  z.strictObject({ action: z.literal("register"), revision: revision.nullable(), baseUrl, ...issued,
    pat: z.string().regex(/^[!-~]+$/).max(16384), accountId: z.string().min(1).optional() })
    .refine(input => input.tokenId !== undefined || input.tokenName === undefined && input.expiresAt === undefined),
  z.strictObject({ action: z.literal("check"), revision }),
  z.strictObject({ action: z.literal("disconnect"), revision }),
]);
const request = z.strictObject({
  path: z.string(),
  init: z.strictObject({
    method: z.enum(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]).optional(),
    headers: z.record(z.string(), z.string()).optional(), body: z.string().optional(),
    timeoutMs: z.number().int().positive().max(2_147_483_647).optional(),
  }).optional(),
});
const invalid = () => new PluginPublicError("connection_invalid_request", "Invalid Jira connection request.");
const expired = () => new PluginPublicError("connection_expired", "Reconnect Jira in Account connections.");
const unavailable = () => new PluginPublicError("connection_unavailable", "Jira connection unavailable.");

function publicStatus(row?: Stored): ConnectionStatus {
  return row ? { service: "jira", configured: true, baseUrl: row.baseUrl, accountName: row.accountName, status: row.status }
    : { service: "jira", configured: false, status: "disconnected" };
}

function connectionDetails(row: Stored): ConnectionDetails {
  const { tokenId, login, email, tokenName, expiresAt, checkedAt } = row;
  return { issued: tokenId !== undefined, login, email, tokenName, expiresAt, checkedAt };
}

function resolveRequest(base: string, value: unknown) {
  const parsed = request.safeParse(value);
  if (!parsed.success) throw invalid();
  const { path, init = {} } = parsed.data;
  const url = URL.parse(base + path);
  if (!/^\/(?!\/)/.test(path) || /[\\#\u0000-\u001f]/.test(path) || !url || url.origin !== new URL(base).origin ||
      !url.href.startsWith(base + "/")) throw invalid();
  // Keep token issuance in the Desktop consent flow, including encoded path variants.
  let route: string;
  try { route = decodeURIComponent(path.split("?")[0]!); } catch { throw invalid(); }
  if (/[\\%;]/.test(route) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(route) || /\/rest\/pat(?:\/|$)/i.test(route.replace(/\/+/g, "/"))) throw invalid();
  const headers = new Headers();
  try {
    for (const [key, entry] of Object.entries(init.headers ?? {})) {
      if (!/^(authorization|cookie2?|host|proxy-authorization|content-length|transfer-encoding|connection|forwarded|x-forwarded-.+)$/i.test(key))
        headers.set(key, entry);
    }
  } catch { throw invalid(); }
  const method = init.method ?? "GET";
  if ((method === "GET" || method === "HEAD") && init.body !== undefined) throw invalid();
  return { url, method, headers, body: init.body, timeoutMs: init.timeoutMs ?? 8000 };
}

/** One user-owned Jira account per Host. Serialize publication, never queue a plugin fetch behind another fetch. */
export class AccountConnections {
  private tail = Promise.resolve();
  private cachedToken?: { revision: string; pat: Promise<string> };
  constructor(private file: string, private secrets: PluginSecretStore = new WindowsPluginSecretStore(file + ".secrets"),
    private send: typeof fetch = fetch) {}

  private exclusive<T>(work: () => Promise<T>) {
    const result = this.tail.then(work);
    this.tail = result.then(() => {}, () => {});
    return result;
  }

  private async read() {
    try { return metadata.parse(JSON.parse(await readFile(this.file, "utf8"))); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw unavailable(); }
  }

  private async save(row: Stored) {
    const temporary = this.file + "." + randomUUID() + ".tmp";
    await mkdir(path.dirname(this.file), { recursive: true });
    try {
      await writeFile(temporary, JSON.stringify(metadata.parse(row)), { flag: "wx" });
      await rename(temporary, this.file);
    } finally { await rm(temporary, { force: true }).catch(() => {}); }
  }

  private async status(row?: Stored) {
    if (!row) return;
    // Keep the metadata available for replacement or removal if the encrypted file was lost.
    if (!this.secrets.supported || !await this.secrets.status("jira", row.revision).catch(() => false))
      return { ...row, status: "needs_reauth" as const };
    return row;
  }

  private async token(row: Stored) {
    if (this.cachedToken?.revision === row.revision) return this.cachedToken.pat;
    // Share a single DPAPI read across simultaneous requests, without retaining failures.
    const pat = this.secrets.read("jira", row.revision).then(value => {
      if (!value) throw unavailable();
      return value;
    });
    this.cachedToken = { revision: row.revision, pat };
    try { return await pat; }
    catch (error) {
      if (this.cachedToken?.pat === pat) this.cachedToken = undefined;
      throw error;
    }
  }

  private async myself(base: string, pat: string) {
    const result = await this.send(base + "/rest/api/2/myself", {
      headers: { Authorization: "Bearer " + pat, Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(8000),
    });
    if (result.status !== 200) {
      await result.body?.cancel().catch(() => {});
      if (result.status === 401) return;
      throw unavailable();
    }
    const account = jiraAccount(await result.json());
    if (!account) throw unavailable();
    assertNoPluginSecrets(account, [pat]);
    return account;
  }

  private async revoke(row: Stored) {
    if (!row.tokenId) return;
    try {
      const pat = await this.token(row);
      const response = await this.send(row.baseUrl + "/rest/pat/latest/tokens/" + row.tokenId,
        { method: "DELETE", headers: { Authorization: "Bearer " + pat }, redirect: "error", signal: AbortSignal.timeout(5000) });
      await response.body?.cancel();
    } catch { /* Remote revocation is best effort. Local deletion is required. */ }
  }

  private async removeToken(row: Stored) {
    try {
      await this.revoke(row);
      await this.secrets.delete("jira", row.revision);
    } finally {
      // A fetch may already be using the newly published connection.
      if (this.cachedToken?.revision === row.revision) this.cachedToken = undefined;
    }
  }

  async execute(value: unknown) {
    const parsed = command.safeParse(value);
    const operation = "connections." + (parsed.success ? parsed.data.action : "invalid");
    const receipt = { operation, requestId: randomUUID(), version: 1, scope: "host" };
    let writing = false;
    try {
      if (!parsed.success) throw invalid();
      const input = parsed.data;
      const row = await this.exclusive(async () => {
        const old = await this.read();
        if (input.action === "status") return this.status(old);
        if (input.revision !== (old?.revision ?? null)) throw invalid();
        if (input.action === "register") {
          if (!this.secrets.supported) throw unavailable();
          const account = await this.myself(input.baseUrl, input.pat);
          if (!account) throw expired();
          if (input.accountId !== undefined && input.accountId !== account.id) throw invalid();
          const next: Stored = { baseUrl: input.baseUrl, revision: randomUUID(), tokenId: input.tokenId,
            tokenName: input.tokenName, expiresAt: input.expiresAt, status: "connected", accountName: account.accountName,
            login: account.login, email: account.email, checkedAt: Date.now() };
          assertNoPluginSecrets(next, [input.pat]);
          // A failed replacement must not pair a new server with the previous PAT.
          await this.secrets.set("jira", next.revision, input.pat);
          try { await this.save(next); }
          catch (error) { await this.secrets.delete("jira", next.revision); throw error; }
          writing = true;
          if (old) await this.removeToken(old);
          return next;
        }
        if (!old) throw invalid();
        if (input.action === "disconnect") {
          writing = true;
          await this.removeToken(old);
          await rm(this.file);
          return;
        }
        const account = await this.myself(old.baseUrl, await this.token(old));
        old.status = account ? "connected" : "needs_reauth";
        old.checkedAt = Date.now();
        if (account) {
          old.accountName = account.accountName;
          old.login = account.login;
          old.email = account.email;
        }
        await this.save(old);
        return old;
      });
      const connection: AccountConnection = { ...publicStatus(row), revision: row?.revision ?? null,
        ...row && { details: connectionDetails(row) } };
      return { receipt: { ...receipt, outcome: "success" }, connection };
    } catch (error) {
      return { receipt: { ...receipt, outcome: writing ? "uncertain" : "failure" },
        code: error instanceof PluginPublicError ? error.code : "connection_unavailable" };
    }
  }

  async plugin(action: unknown, value: unknown): Promise<ConnectionStatus | ConnectionResponse> {
    try {
      const row = await this.read();
      if (action === "status") return publicStatus(await this.status(row));
      if (action !== "fetch") throw invalid();
      if (!row) throw new PluginPublicError("connection_not_configured", "Connect Jira in Account connections.");
      const { url, method, headers, body, timeoutMs } = resolveRequest(row.baseUrl, value);
      if (row.status === "needs_reauth") throw expired();
      const pat = await this.token(row);
      headers.set("Authorization", "Bearer " + pat);
      const response = await this.send(url, { method, headers, body, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
      if (response.status === 401) {
        await response.body?.cancel().catch(() => {});
        await this.exclusive(async () => {
          const current = await this.read();
          if (current?.revision === row.revision) await this.save({ ...current, status: "needs_reauth" });
        });
        throw expired();
      }
      const result = safePluginValue({ ok: response.ok, status: response.status, statusText: response.statusText,
        headers: Object.fromEntries([...response.headers].filter(([name]) => !/^(set-cookie2?|cookie|authorization)$/i.test(name))),
        body: await response.text() }, [pat]);
      assertNoPluginSecrets(result, [pat]);
      return result;
    } catch (error) {
      if (error instanceof PluginPublicError) throw error;
      throw unavailable();
    }
  }
}
