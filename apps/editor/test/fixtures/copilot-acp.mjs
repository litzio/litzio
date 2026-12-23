import { createInterface } from "node:readline";
import { spawn } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync, existsSync } from "node:fs";
const log = process.argv[2];
// Copilot CLI 1.0.114 BYOK: COPILOT_PROVIDER_BASE_URL needs COPILOT_MODEL, and a session lists only auto and that model.
const byok = process.env.COPILOT_PROVIDER_BASE_URL === undefined ? null : { baseUrl: process.env.COPILOT_PROVIDER_BASE_URL, apiKey: process.env.COPILOT_PROVIDER_API_KEY ?? null,
  vision: process.env.COPILOT_PROVIDER_VISION ?? null, wireApi: process.env.COPILOT_PROVIDER_WIRE_API ?? null, model: process.env.COPILOT_MODEL ?? null, offline: process.env.COPILOT_OFFLINE ?? null };
if (log) appendFileSync(log, JSON.stringify({ pid: process.pid, startedAt: Date.now(), args: process.argv.slice(3), hostOrigin: process.env.LITZIO_HOST_ORIGIN ?? null, byok }) + "\n");
process.once("exit", () => {
  if (log && existsSync(log)) appendFileSync(log, JSON.stringify({ exitedPid: process.pid, exitedAt: Date.now() }) + "\n");
});
if (process.argv.includes("--fixture-exit-once") && !existsSync(log + ".exit")) { writeFileSync(log + ".exit", "exit"); process.exit(3); }
let hangInitialize = false;
// The first `launches` runs answer initialize only after `ms`, as a CLI just installed does; the test writes and rewrites the file.
const slowFile = log + ".slow", slow = process.argv.includes("--fixture-slow-launches") && existsSync(slowFile) ? JSON.parse(readFileSync(slowFile, "utf8")) : { launches: 0 };
if (slow.launches > 0) writeFileSync(slowFile, JSON.stringify({ ...slow, launches: slow.launches - 1 }));
// The account is read once, at launch: a sign-in elsewhere reaches only a later process.
const signedOut = process.argv.includes("--fixture-sign-in-file") && !existsSync(log + ".signed-in");
if (process.argv.includes("--fixture-orphan-stdout-once") && !existsSync(log + ".orphan")) {
  writeFileSync(log + ".orphan", "orphan");
  // A detached descendant outside the stopped tree keeps this ACP stdout open
  // after the fixture exits, so the Host cannot confirm termination.
  const orphan = spawn(process.execPath, ["-e", "setTimeout(() => {}, 120000)"], { stdio: ["ignore", "inherit", "ignore"], detached: true });
  orphan.unref();
  appendFileSync(log, JSON.stringify({ orphanPid: orphan.pid }) + "\n");
  hangInitialize = process.argv.includes("--fixture-hang-initialize");
}
const defaultModes = { currentModeId: "agent", availableModes: ["agent", "plan", "autopilot", "allow-all"].map(id => ({ id, name: id === "agent" ? "Agent" : id === "plan" ? "Plan" : id })) };
const defaultConfig = [{ id: "allow_all", name: "Allow All", type: "select", currentValue: "off", options: ["on", "off"].map(value => ({ value, name: value })) },
  ...(process.argv.includes("--fixture-config") ? [{ id: "model", category: "model", name: "Model", type: "select", currentValue: "copilot-model", options: ["auto", "copilot-model", "max-only"].map(value => ({ value, name: value })) }, { id: "reasoning", category: "thought_level", name: "Thought level", type: "select", currentValue: "low", options: ["low", "high"].map(value => ({ value, name: value })) }] : [])];
// A BYOK session offers mode, model (auto and COPILOT_MODEL) and allow_all, without a reasoning option.
if (byok) defaultConfig.push({ id: "model", category: "model", name: "Model", type: "select", currentValue: byok.model, options: ["auto", byok.model].map(value => ({ value, name: value })) });
const noAllowAll = process.argv.includes("--fixture-no-allow-all");
const initialConfig = noAllowAll ? defaultConfig.filter(option => option.id !== "allow_all") : defaultConfig;
const sessions = new Map();
const sessionState = id => {
  if (!sessions.has(id)) sessions.set(id, structuredClone({ modes: defaultModes, configOptions: initialConfig }));
  const { modes, configOptions } = sessions.get(id);
  return byok ? { models: { currentModelId: byok.model, availableModels: [{ modelId: "auto", name: "Auto" }, { modelId: byok.model, name: byok.model }] }, modes, configOptions }
  : { models: { currentModelId: "copilot-model", availableModels: [{ modelId: "copilot-model", name: "Copilot fixture model" }, ...(process.argv.includes("--fixture-config") ? [{ modelId: "max-only", name: "Max only" }] : [])] }, modes, configOptions };
};
const send = message => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
const updateSession = (sessionId, update) => send({ method: "session/update", params: { sessionId, update } });
const commandList = { sessionUpdate: "available_commands_update", availableCommands: [] };
const fixtureReplay = process.argv.includes("--fixture-replay");
let session = 0, pending, delayedLoad;
const prompts = new Map();
const selectedModels = new Map();
const loaded = new Set();
const optionsFor = id => {
  const { configOptions } = sessionState(id);
  return selectedModels.get(id) === "auto" ? configOptions.filter(option => option.id !== "reasoning") : configOptions;
};
createInterface({ input: process.stdin }).on("line", line => {
  const request = JSON.parse(line); if (log) appendFileSync(log, line + "\n");
  if (!request.method) {
    if (request.id === "question-unsupported" && pending) {
      send({ method: "session/update", params: { sessionId: pending.sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: request.error ? "Interactive question unsupported" : "Unexpected question acceptance" } } } });
      send({ id: pending.id, result: { stopReason: "end_turn" } }); pending = undefined;
    }
    if (request.id === "permission" && pending) send({ method: "session/update", params: { sessionId: pending.sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `Permission result: ${JSON.stringify(request.result)}` } } } });
    return;
  }
  const { id, method, params } = request;
  const reply = result => send({ id, result });
  if (method === "initialize") { if (!hangInitialize) setTimeout(reply, slow.launches > 0 ? slow.ms : 0, { protocolVersion: 1, agentCapabilities: { loadSession: true }, agentInfo: { name: "fake-copilot", version: "1.0.0" } }); }
  else if (method === "session/new") {
    if (process.argv.includes("--fixture-session-error") || process.argv.includes("--fixture-session-error-once") && !existsSync(log + ".session")) {
      if (log) writeFileSync(log + ".session", "failed"); send({ id, error: { code: -32603, message: "Copilot session fixture failure", data: { token: "must-not-be-displayed" } } }); return; }
    // The Copilot CLI refuses a session with ACP's auth_required when no account is signed in.
    if (signedOut || process.argv.includes("--fixture-auth-required")) { send({ id, error: { code: -32000, message: "Authentication required" } }); return; }
    const sessionId = `copilot-${process.pid}-${++session}`;
    loaded.add(sessionId);
    // A later session (after the catalog) answers only once the test writes the release file.
    if (process.argv.includes("--fixture-hold-new-session") && session > 1) {
      const held = setInterval(() => { if (existsSync(log + ".release")) { clearInterval(held); reply({ sessionId, ...sessionState(sessionId) }); } }, 50);
      return;
    }
    reply({ sessionId, ...sessionState(sessionId) });
  }
  else if (method === "session/load") {
    if (loaded.has(params.sessionId)) { send({ id, error: { code: -32603, message: `Session ${params.sessionId} is already loaded` } }); return; }
    loaded.add(params.sessionId);
    if (process.argv.includes("--fixture-delay-load-once") && !existsSync(log + ".loaded")) {
      writeFileSync(log + ".loaded", "loaded");
      send({ method: "session/update", params: { sessionId: params.sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Delayed load accepted" } } } });
      // Complete only after the Host retires the timed-out connection, not
      // after an assumed wall-clock delay or platform-specific exit ordering.
      delayedLoad = () => {
        reply(sessionState(params.sessionId));
        send({ method: "session/update", params: { sessionId: params.sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Delayed load completed" } } } });
      };
      return;
    }
    if (fixtureReplay) {
      const { modes, configOptions } = sessionState(params.sessionId);
      // Reproduce a command-list refresh before the provider replays any messages.
      updateSession(params.sessionId, commandList);
      updateSession(params.sessionId, { sessionUpdate: "current_mode_update", currentModeId: modes.currentModeId });
      updateSession(params.sessionId, { sessionUpdate: "config_option_update", configOptions });
      const prior = readFileSync(log, "utf8").trim().split("\n").map(line => JSON.parse(line))
        .find(row => row.method === "session/prompt" && row.params.sessionId === params.sessionId);
      if (prior) {
        updateSession(params.sessionId, { sessionUpdate: "user_message_chunk", content: prior.params.prompt[0] });
        updateSession(params.sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "한글 ACP answer" } });
      }
    }
    reply(sessionState(params.sessionId));
  }
  else if (method === "session/set_mode") {
    const { modes } = sessionState(params.sessionId);
    modes.currentModeId = params.modeId;
    if (fixtureReplay) updateSession(params.sessionId, commandList);
    updateSession(params.sessionId, { sessionUpdate: "current_mode_update", currentModeId: params.modeId });
    reply({});
  }
  else if (method === "session/set_config_option") {
    if (noAllowAll && params.configId === "allow_all") {
      send({ id, error: { code: -32602, message: "Unknown config option 'allow_all'." } }); return;
    }
    const { configOptions } = sessionState(params.sessionId);
    if (params.configId === "model") {
      selectedModels.set(params.sessionId, params.value);
      if (byok && params.value !== byok.model && params.value !== "auto") { send({ id, error: { code: -32602, message: `Invalid modelId '${params.value}': not one of this session's models.` } }); return; }
      const reasoning = configOptions.find(option => option.id === "reasoning");
      if (reasoning) reasoning.options = (params.value === "max-only" ? ["max"] : ["low", "max"]).map(value => ({ value, name: value }));
      if (reasoning && params.value === "max-only") reasoning.currentValue = "max";
    }
    if (process.argv.includes("--fixture-config") && params.configId === "reasoning" && selectedModels.get(params.sessionId) === "auto") { send({ id, error: { code: -32602, message: "This model does not support reasoning_effort configuration." } }); return; }
    configOptions.find(option => option.id === params.configId).currentValue = params.value;
    // Model config returns authoritative state even without a notification.
    if (params.configId !== "model") send({ method: "session/update", params: { sessionId: params.sessionId, update: { sessionUpdate: "config_option_update", configOptions: optionsFor(params.sessionId) } } });
    const options = optionsFor(params.sessionId);
    // Model switching can return choices without the current permission value.
    reply({ configOptions: params.configId === "model" && params.value === "max-only" ? options.filter(option => option.id !== "allow_all") : options });
  }
  else if (method === "session/set_model") {
    const { configOptions } = sessionState(params.sessionId);
    if (params.modelId === "EXIT PROCESS") process.exit(23);
    if (params.modelId === "HANG REQUEST") return;
    if (byok && params.modelId !== byok.model && params.modelId !== "auto") { send({ id, error: { code: -32602, message: `Invalid modelId '${params.modelId}': not one of this session's models.` } }); return; }
    selectedModels.set(params.sessionId, params.modelId);
    if (process.argv.includes("--fixture-config")) {
      const reasoning = configOptions.find(option => option.id === "reasoning");
      reasoning.options = ["low", "max"].map(value => ({ value, name: value }));
      send({ method: "session/update", params: { sessionId: params.sessionId, update: { sessionUpdate: "config_option_update", configOptions: params.modelId === "auto" ? configOptions.filter(option => option.id !== "reasoning") : configOptions } } });
    }
    reply({});
  }
  else if (method === "session/prompt") {
    if (params.prompt[0].text.includes("User message:\nEDIT FIXTURE ")) {
      const file = JSON.parse(params.prompt[0].text.split("User message:\nEDIT FIXTURE ")[1].split("\n")[0]), oldText = readFileSync(file, "utf8"), newText = "ACP after\n";
      send({method:"session/update", params:{sessionId:params.sessionId,update:{sessionUpdate:"tool_call",toolCallId:"edit-fixture",title:file,kind:"edit",status:"in_progress",content:[{type:"diff",path:file,oldText,newText}]}}});
      writeFileSync(file,newText);
      send({method:"session/update", params:{sessionId:params.sessionId,update:{sessionUpdate:"tool_call_update",toolCallId:"edit-fixture",status:"completed"}}});
      reply({stopReason:"end_turn"}); return;
    }
    if (params.prompt[0].text.includes("USAGE FIXTURE")) {
      send({ method: "session/update", params: { sessionId: params.sessionId, update: { sessionUpdate: "usage_update", used: 15000, size: 200000, cost: { amount: 0.25, currency: "USD" } } } });
      reply({ stopReason: "end_turn", usage: { totalTokens: 14000, inputTokens: 13995, outputTokens: 5 } }); return;
    }
    if (params.prompt[0].text.includes("AUTH REQUIRED")) { send({ id, error: { code: -32000, message: "Authentication required" } }); return; }
    if (params.prompt[0].text.includes("FAIL THIS TURN")) { send({ id, error: { code: -32000, message: "Copilot quota fixture failure" } }); return; }
    if (params.prompt[0].text.includes("COMPLETE THIS TURN")) { reply({ stopReason: "end_turn" }); return; }
    pending = { id, sessionId: params.sessionId }; prompts.set(params.sessionId, pending);
    if (process.argv.includes("--fixture-question")) {
      send({ id: "question-unsupported", method: "session/request_user_input", params: { sessionId: params.sessionId, questions: [{ title: "Travel style?", options: ["Rest", "Food"] }] } }); return;
    }
    send({ method: "session/update", params: { sessionId: params.sessionId, update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Checking ACP context." } } } });
    send({ method: "session/update", params: { sessionId: params.sessionId, update: { sessionUpdate: "tool_call", toolCallId: "shell-step", title: "echo fixture", kind: "execute", status: "in_progress" } } });
    send({ method: "session/update", params: { sessionId: params.sessionId, update: { sessionUpdate: "tool_call_update", toolCallId: "shell-step", status: "failed", content: [{ type: "content", content: { type: "text", text: "fixture failure" } }] } } });
    send({ method: "session/update", params: { sessionId: params.sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "한글 ACP answer" } } } });
    send({ id: "permission", method: "session/request_permission", params: { sessionId: params.sessionId, toolCall: { toolCallId: "edit", kind: "edit", title: "Write file", locations: [{ path: JSON.parse(params.prompt[0].text.match(/Permission fixture path: ("[^\n]+")/)?.[1] ?? '"/outside-fixture/new.txt"') }] }, options: [{ optionId: "once", kind: "allow_once", name: "Allow once" }, { optionId: "session", kind: "allow_always", name: "Allow for this session" }, { optionId: "no", kind: "reject_once", name: "Reject once" }] } });
  } else if (method === "session/cancel") {
    const prompt = prompts.get(params.sessionId);
    if (prompt) { send({ id: prompt.id, result: { stopReason: "cancelled" } }); prompts.delete(params.sessionId); }
  } else send({ id, error: { code: -32601, message: `Unsupported fixture method: ${method}` } });
}).on("close", () => delayedLoad?.());
