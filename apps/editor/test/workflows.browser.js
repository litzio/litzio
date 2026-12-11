async (page, { expect, pluginFixture, screenshots, brand }) => {
  if (!screenshots) {
    const session = await page.context().newCDPSession(page);
    await session.send("Emulation.setTimezoneOverride", { timezoneId: "UTC" });
    expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe("UTC");
    // Earlier scenarios can move the persistent context's clock.
    await page.clock.setSystemTime(Date.now());
  }
  const origin = await page.evaluate(() => location.origin);
  const post = async (route, data) => {
    const response = await page.request.post(origin + route, { data, headers: { Origin: origin, Connection: "close" } });
    const result = await response.json();
    expect(result.receipt?.outcome, result.error ?? result.message ?? JSON.stringify(result)).toBe("success");
    return result;
  };
  const workflow = data => post("/api/workflows", data);

  const activity = page.getByTestId("activity-bar");
  const open = activity.getByRole("button", { name: "Workflows", exact: true });
  const panel = page.getByRole("tabpanel", { name: "Workflows" });
  const center = page.locator(".notification-center");
  const bell = center.getByRole("button", { name: "Notifications", exact: true });
  const card = center.getByRole("listitem").filter({ has: page.getByRole("button", { name: "Open Workflows", exact: true }) });
  const waiting = panel.getByRole("region", { name: "Waiting for you", exact: true });
  const runs = panel.getByRole("region", { name: "Runs", exact: true });
  const capture = async (name, width = 1440, height = 900, theme = "light", directory = "workflows-2390") => {
    if (!screenshots) return;
    await page.setViewportSize({ width, height });
    await page.locator("html").evaluate((html, mode) => { html.dataset.theme = mode; }, theme);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `tmp/${directory}/${name}.png`,
      style: ".activity-bar-status { visibility: hidden !important; }" });
  };
  const triggers = async () => {
    const steps = [{ id: "review", kind: "approval", title: "Review" }];
    const folder = { kind: "folder", folder: pluginFixture.folder, extensions: [".wav", ".m4a"] };
    const arrival = { id: "arrival", name: "회의 녹음 정리", steps, triggers: [folder] };
    const schedule = { id: "schedule", name: "정기 보고서 확인", steps, triggers: [{ kind: "interval", minutes: 30 }] };
    const manual = { id: "manual", name: "수동 문서 검토", steps };
    for (const definition of [arrival, schedule, manual]) await workflow({ action: "register", definition });
    await workflow({ action: "enable", id: arrival.id });
    if (screenshots) {
      await page.evaluate(prefix => localStorage.setItem(prefix + ".uiLanguage", "ko"), brand.storagePrefix);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.reload();
    }
    const tabName = screenshots ? "업무 흐름" : "Workflows";
    const tab = page.getByRole("tabpanel", { name: tabName, exact: true });
    const row = name => tab.getByRole("region", { name, exact: true });
    const toggle = name => row(name).getByRole("switch", { name: screenshots ? `${name} 자동 시작` : `Automatic start for ${name}`, exact: true });
    await activity.getByRole("button", { name: tabName, exact: true }).click();
    await expect(toggle(arrival.name)).toBeChecked();
    await expect(row(manual.name).getByRole("switch")).toHaveCount(0);
    const scheduled = toggle(schedule.name);
    const nextRun = row(schedule.name).locator("time");
    await expect(scheduled).not.toBeChecked();
    await scheduled.click();
    await expect(scheduled).toBeChecked();
    await expect(nextRun).toHaveText(screenshots ? /^다음 실행 .+/ : /^Next run .+/);
    if (screenshots) {
      await capture("list-ko-1440-light", 1440, 900, "light", "workflows-2411");
      await capture("list-ko-1440-dark", 1440, 900, "dark", "workflows-2411");
      await capture("list-ko-1920-light", 1920, 1080, "light", "workflows-2411");
      await capture("list-ko-640-dark", 640, 900, "dark", "workflows-2411");
    } else {
      await scheduled.click();
      await expect(scheduled).not.toBeChecked();
      await expect(scheduled).toBeEnabled();
      await expect(nextRun).toHaveCount(0);
    }

    await workflow({ action: "register", definition: { ...arrival, triggers: [folder, { ...folder, extensions: [".mp3"] }] } });
    const refused = toggle(arrival.name);
    await expect(refused).not.toBeChecked();
    const refusal = page.waitForResponse(response => response.url() === origin + "/api/workflows" &&
      response.request().postDataJSON()?.action === "enable");
    await refused.click();
    const response = await refusal;
    expect(response.status()).toBe(400);
    expect(await response.json()).toMatchObject({ code: "duplicate_trigger_folder", receipt: { outcome: "refused" } });
    const reason = screenshots ? "이 흐름의 시작 조건이 같은 폴더를 가리킵니다." : "Multiple triggers in this workflow point to the same folder.";
    await expect(row(arrival.name).getByRole("alert")).toHaveText(reason);
    await expect(refused).not.toBeChecked();
    await expect(refused).toHaveAccessibleDescription(reason);
    await capture("refusal-ko-1440-light", 1440, 900, "light", "workflows-2411");

    for (const definition of [arrival, schedule, manual]) await workflow({ action: "remove", id: definition.id });
    if (screenshots) {
      await page.evaluate(prefix => localStorage.removeItem(prefix + ".uiLanguage"), brand.storagePrefix);
      await page.reload();
    } else {
      await page.getByRole("button", { name: "Close Workflows", exact: true }).click();
    }
  };
  await triggers();
  await page.setViewportSize({ width: 1440, height: 900 });
  await open.click();
  await expect(panel.getByText("No workflows", { exact: true })).toBeVisible();
  await capture("empty-1440-light");
  await page.getByRole("button", { name: "Close Workflows", exact: true }).click();

  const approval = { id: "review", kind: "approval", title: "Approve the meeting notes", message: "Check the draft before passing it on." };
  const operation = "fixture.workflow.prepare";
  const definition = { id: "meeting", name: "Meeting notes", steps: [
    { id: "prepare", kind: "plugin", operation, input: { name: "{{trigger.name}}", file: "{{trigger.file}}" } },
    approval,
  ] };
  await post("/api/plugins", { action: "install", directory: pluginFixture.directory });
  await workflow({ action: "register", definition });
  await open.click();
  await panel.getByRole("button", { name: "Run Meeting notes", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Run Meeting notes", exact: true });
  await expect(form.getByRole("textbox", { name: "Name", exact: true })).toBeVisible();
  await capture("inputs-1440-light");
  await form.getByRole("button", { name: "File Choose file", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Choose file", exact: true });
  await picker.getByRole("button", { name: "Edit path", exact: true }).click();
  const separator = pluginFixture.folder.includes("\\") ? "\\" : "/";
  await picker.getByRole("combobox", { name: "File path" }).fill(pluginFixture.folder + separator);
  await picker.getByRole("option", { name: /sample\.wav/ }).click();
  await picker.getByTestId("folder-open").click();
  await expect(form.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("sample");
  await form.getByRole("textbox", { name: "Name", exact: true }).fill("Weekly review");
  await form.getByRole("button", { name: "Run workflow", exact: true }).click();
  await expect(form).toBeHidden();
  await expect(waiting.getByText(approval.title, { exact: true })).toBeVisible();
  await expect(runs.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await expect(runs.getByRole("button", { name: "Reject", exact: true })).toHaveCount(0);
  await expect(runs.getByRole("button", { name: "Cancel run", exact: true })).toBeVisible();
  await expect(runs.locator("time")).toHaveText(/^\d{1,2}:\d{2} [AP]M$/);
  await expect(card).toHaveCount(1);
  const { runs: started } = await workflow({ action: "runs" });
  const { run } = await workflow({ action: "run-show", run: started[0].id });
  expect(run.trigger).toEqual({ name: "Weekly review", file: pluginFixture.folder + separator + "sample.wav" });
  await bell.click();
  await capture("list-1440-light");
  await capture("list-1440-dark", 1440, 900, "dark");
  await capture("list-1920-light", 1920, 1080);
  await waiting.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(runs.getByText("Succeeded", { exact: true })).toBeVisible();
  await expect(waiting).toBeHidden();
  await expect(bell).toHaveAccessibleDescription("Notifications: none");
  await runs.getByRole("button", { name: "Meeting notes", exact: true }).click();
  await expect(panel.getByText("Weekly review", { exact: true })).toBeVisible();
  const steps = panel.getByRole("region", { name: "Steps", exact: true });
  await expect(steps.locator("time")).toHaveCount(2);
  await expect(steps.getByText(/^\d+ (sec|min)$/)).toHaveCount(2);
  await panel.getByRole("button", { name: "Back to Runs", exact: true }).click();
  await expect(runs.getByRole("button", { name: "Meeting notes", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Close Workflows", exact: true }).click();

  // Seed a wait through the public Host operation while the tab is closed.
  const { run: second } = await workflow({ action: "start", id: definition.id, input: run.trigger });
  await expect(center).toHaveAttribute("data-presentation", "automatic", { timeout: 20_000 });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(approval.title);
  await capture("notification-1440-light");
  await card.getByRole("button", { name: "Open Workflows", exact: true }).click();
  await expect(panel).toBeVisible();
  await expect(waiting.getByText(approval.title, { exact: true })).toBeVisible();
  await expect(card).toHaveCount(1);

  const assistantStep = { id: "summary", kind: "assistant", permission: "read-only",
    prompt: "Summarize {{trigger.topic}}", output: "{{trigger.output}}", references: ["{{trigger.source}}"] };
  await page.getByRole("button", { name: "Close Workflows", exact: true }).click();
  await workflow({ action: "register", definition: { id: "summary", name: "Meeting summary", steps: [assistantStep] } });
  await open.click();
  await panel.getByRole("button", { name: "Run Meeting summary", exact: true }).click();
  const assistantForm = page.getByRole("dialog", { name: "Run Meeting summary", exact: true });
  for (const field of ["topic", "output", "source"]) {
    await expect(assistantForm.getByRole("textbox", { name: field, exact: true })).toBeVisible();
  }
  await assistantForm.getByRole("button", { name: "Cancel", exact: true }).click();

  // Supply a running assistant snapshot to check the UI handoff without launching a provider.
  const assistantId = "7e725101-9d18-4ce6-97ea-7904ed2cd584";
  const timestamp = new Date().toISOString();
  const { runs: before, receipt } = await workflow({ action: "runs" });
  const assistantRun = { id: "summary-run", workflow: "summary", name: "Meeting summary", step: "summary",
    state: "running", createdAt: timestamp, queuedAt: timestamp, assistant: { conversationId: assistantId, waitingFor: "permission" } };
  const mockRuns = route => route.request().postDataJSON().action === "runs"
    ? route.fulfill({ json: { receipt, runs: [assistantRun, ...before] } }) : route.continue();
  const assistantSettings = { provider: "codex", model: "gpt-6.1-sol", reasoningEffort: "medium", permissionMode: "read-only" };
  const assistantModel = { id: assistantSettings.model, model: assistantSettings.model, displayName: "Codex",
    defaultReasoningEffort: "medium", supportedReasoningEfforts: [{ reasoningEffort: "medium" }] };
  const question = { requestId: "permission", turnId: "assistant-turn", delivery: "blocking", status: "pending", approval: true,
    questions: [{ id: "decision", header: "Permission request", question: "Use the meeting notes?", isOther: false, isSecret: false,
      options: [{ label: "Allow once", description: "" }, { label: "Reject", description: "" }] }] };
  const conversation = { ...assistantSettings, id: assistantId, title: "Meeting summary · summary", folders: [],
    createdAt: Date.now(), updatedAt: Date.now(), userInput: question,
    turns: [{ id: question.turnId, status: "inProgress", items: [{ id: "permission", kind: "question", text: "", question }] }] };
  const mockConversations = route => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toEqual({ action: "resume", id: assistantId });
      return route.fulfill({ json: conversation });
    }
    return route.fulfill({ json: route.request().url().includes("?id=") ? conversation : [] });
  };
  const mocks = [
    ["**/api/workflows", mockRuns],
    ["**/api/assistant/settings*", route => route.fulfill({ json: assistantSettings })],
    ["**/api/assistant/models*", route => route.fulfill({ json: { provider: "codex", models: [assistantModel] } })],
    ["**/api/assistant/diagnostics*", route => route.fulfill({ json: { provider: "codex", connected: true, account: { type: "chatgpt" } } })],
    ["**/api/assistant/conversations*", mockConversations],
  ];
  for (const [route, handler] of mocks) await page.route(route, handler);
  const assistantWait = waiting.getByRole("button", { name: "Open conversation", exact: true });
  await expect(assistantWait).toBeVisible();
  await expect(waiting.getByText("Permission request", { exact: true })).toBeVisible();
  await expect(card).toHaveCount(1);
  if (await center.getAttribute("data-presentation") !== "closed") await bell.click();
  await capture("assistant-waiting-1440-light");
  await capture("assistant-waiting-1440-dark", 1440, 900, "dark");
  if (screenshots) await page.locator("html").evaluate(html => { html.dataset.theme = "light"; });
  await assistantWait.click();
  const assistantPanel = page.getByTestId("assistant-panel");
  await expect(assistantPanel.getByText("Use the meeting notes?", { exact: true })).toBeVisible();
  await assistantPanel.getByRole("button", { name: "Close assistant", exact: true }).click();
  await page.unroute("**/api/workflows", mockRuns);
  await expect(assistantWait).toBeHidden();
  await workflow({ action: "remove", id: "summary" });

  const clean = async () => {
    await workflow({ action: "cancel", run: second.id });
    await workflow({ action: "remove", id: definition.id });
    await post("/api/plugins", { action: "unregister", id: "fixture.workflow" });
  };
  if (!screenshots) { await clean(); return; }
  if (await center.getAttribute("data-presentation") !== "closed") await bell.click();
  const failed = { id: "unavailable", name: "Recording check", steps: [
    { id: "prepare", kind: "plugin", operation, input: { name: "Unavailable recording" } },
  ] };
  await workflow({ action: "register", definition: failed });
  await workflow({ action: "start", id: failed.id });
  await runs.getByRole("button", { name: failed.name, exact: true }).click();
  await expect(panel.getByRole("region", { name: "Steps" }).getByText(/Plugin operation failed/)).toBeVisible();
  await capture("detail-failed-1440-light");

  await page.evaluate(prefix => localStorage.setItem(prefix + ".uiLanguage", "ko"), brand.storagePrefix);
  await page.setViewportSize({ width: 640, height: 900 });
  await page.reload();
  await activity.getByRole("button", { name: "업무 흐름", exact: true }).click();
  const korean = page.getByRole("tabpanel", { name: "업무 흐름" });
  await expect(korean.getByRole("button", { name: "승인", exact: true }).first()).toBeVisible();
  const koreanBell = center.getByRole("button", { name: "알림", exact: true });
  if (await center.getAttribute("data-presentation") === "automatic") await koreanBell.click();
  await capture("list-ko-640-dark", 640, 900, "dark");
  await workflow({ action: "remove", id: failed.id });
  await clean();
}
