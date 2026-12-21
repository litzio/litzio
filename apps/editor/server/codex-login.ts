import type { CodexAppServer } from "./codex-app-server.ts";
import type { ProviderSignIn } from "./provider-updates.ts";

type Completed = { loginId?: string | null; success: boolean; error?: string | null };

/**
 * Codex's own sign-in over the app-server its conversations use (`account/login/start`): the ChatGPT sign-in in a
 * browser on the Host's computer, or its device code. Codex receives and keeps the token; the Host sees only the address
 * and the one-time code.
 */
export async function codexSignIn(client: CodexAppServer, { deviceCode, signal, started }: Parameters<ProviderSignIn>[0]): Promise<boolean> {
  let loginId: string | undefined, lost = false, settle!: (value: Completed) => void;
  const early: Completed[] = [], completed = new Promise<Completed>(resolve => { settle = resolve; });
  const notification = (method: string, params: Completed) => {
    if (method !== "account/login/completed") return;
    // The completion can precede the response that names this sign-in.
    if (loginId === undefined) early.push(params); else if (params.loginId === loginId) settle(params);
  };
  const disconnected = () => { lost = true; settle({ success: false, error: "Codex app-server exited." }); };
  const aborted = () => settle({ success: false });
  client.on("notification", notification); client.on("disconnected", disconnected); signal.addEventListener("abort", aborted);
  try {
    const login = await client.request<{ loginId?: unknown; authUrl?: unknown; verificationUrl?: unknown; userCode?: unknown }>("account/login/start", { type: deviceCode ? "chatgptDeviceCode" : "chatgpt" });
    const url = deviceCode ? login.verificationUrl : login.authUrl;
    if (typeof login.loginId !== "string" || typeof url !== "string" || deviceCode && typeof login.userCode !== "string") throw new Error("Codex returned no sign-in address.");
    loginId = login.loginId;
    if (!signal.aborted) started(deviceCode ? { deviceCode: { url, code: login.userCode as string } } : { loginUrl: url });
    const result = signal.aborted ? { success: false } : early.find(item => item.loginId === loginId) ?? await completed;
    if (signal.aborted) {
      // Ended by a person, the time limit or Host shutdown: Codex closes its local callback and stops waiting.
      if (!lost) await client.request("account/login/cancel", { loginId }).catch(() => {});
      return false;
    }
    if (!result.success) throw new Error(result.error || "Codex did not complete the sign-in.");
    return true;
  } finally { client.off("notification", notification); client.off("disconnected", disconnected); signal.removeEventListener("abort", aborted); }
}
