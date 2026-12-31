async (page, { expect, openFolderPicker, openPath, pluginFixture, screenshots, brand }) => {
  if (!screenshots) {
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
  const mapCapture = (name, width, height, theme) => capture(name, width, height, theme, "workflows-2421");
  const map = panel.getByRole("region", { name: "Flow map", exact: true });
  const expectMapFits = async () => {
    for (const area of [map, panel.locator(".workflow-surface")]) {
      expect(await area.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
    }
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
    await expectSteadyLayout(panel.locator("button:visible"), () => refused.click());
    const response = await refusal;
    expect(response.status()).toBe(400);
    expect(await response.json()).toMatchObject({ code: "duplicate_trigger_folder", receipt: { outcome: "refused" } });
    const reason = screenshots ? "이 흐름의 시작 조건이 같은 폴더를 가리킵니다." : "Multiple triggers in this workflow point to the same folder.";
    await expect(page.getByRole("alert").filter({ hasText: reason })).toHaveText(reason);
    await expect(refused).not.toBeChecked();
    await expect(refused).toHaveAccessibleDescription(reason);
    await capture("refusal-ko-1440-light", 1440, 900, "light", "workflows-2411");

    if (!screenshots) {
      await row(manual.name).getByRole("button", { name: manual.name, exact: true }).click();
      await panel.getByRole("button", { name: "Save and run" }).click();
      await expect(panel.getByRole("heading", { name: "Run details" })).toBeFocused();
      await panel.getByRole("button", { name: "Approve", exact: true }).click();
      await expect(panel.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
      await panel.getByRole("button", { name: "Back to Runs", exact: true }).click();
      await expect(row(manual.name).getByRole("button", { name: manual.name, exact: true })).toBeFocused();
    }
    for (const definition of [arrival, schedule, manual]) await workflow({ action: "remove", id: definition.id });
    if (screenshots) {
      await page.evaluate(prefix => localStorage.removeItem(prefix + ".uiLanguage"), brand.storagePrefix);
      await page.reload();
    } else {
      await page.getByRole("button", { name: "Close Workflows", exact: true }).click();
    }
  };
  await triggers();
  // Loopback HTTP is trusted. Simulate the missing API on ordinary HTTP.
  await page.evaluate(() => Object.defineProperty(crypto, "randomUUID", { value: undefined }));
  expect(await page.evaluate(() => typeof crypto.randomUUID)).toBe("undefined");
  await page.setViewportSize({ width: 1440, height: 900 });
  await open.click();
  await expect(panel.getByText("No workflows", { exact: true })).toBeVisible();
  await capture("empty-1440-light");
  await page.getByRole("button", { name: "Close Workflows", exact: true }).click();

  const approval = { id: "review", kind: "approval", title: "Approve the meeting notes", message: "Check the draft before passing it on." };
  const operation = "fixture.workflow.prepare";
  const separator = pluginFixture.folder.includes("\\") ? "\\" : "/";
  const definition = { id: "meeting", name: "Meeting notes", steps: [
    { id: "prepare", kind: "plugin", operation, input: { name: "{{trigger.name}}", file: "{{trigger.file}}" } },
    approval,
  ] };
  await post("/api/plugins", { action: "install", directory: pluginFixture.directory });
  await workflow({ action: "register", definition });
  await open.click();
  // Build through the Editor, including a non-executed Assistant step.
  const editFlow = name => panel.getByRole("region", { name, exact: true }).getByRole("button", { name, exact: true });
  const add = async (label, item) => {
    await panel.getByRole("button", { name: label, exact: true }).last().click();
    await page.getByRole("menuitem", { name: item, exact: true }).click();
  };
  const save = () => panel.getByRole("button", { name: "Save workflow", exact: true }).click();
  const followUp = [
    { id: "assign", kind: "assistant", permission: "read-only", output: "/reports/tasks.md",
      prompt: "List all action items from the approved meeting notes with the responsible team, due date, dependencies and outstanding questions for each task." },
    { id: "confirm", kind: "approval", title: "Confirm the assigned owners and deadlines before distribution" },
    { id: "publish", kind: "assistant", permission: "read-only", output: "/reports/agenda.md",
      prompt: "Prepare the next meeting agenda from the confirmed action items and any outstanding questions." },
  ];
  const imported = { id: "imported", name: "Imported flow", triggers: [
    { kind: "interval", minutes: 15 }, { kind: "daily", time: "09:30", days: ["mon"] },
  ], steps: [
    { id: "summary", kind: "assistant", permission: "read-only", prompt: "Prepare notes for {{trigger.topic}}", output: "/reports/notes.md",
      provider: "codex", model: "fixture-model", effort: "low" },
    { id: "review", kind: "approval", title: "Review notes" },
    ...followUp,
  ] };
  const registeredImport = pluginFixture.registerWorkflow ? pluginFixture.registerWorkflow(imported)
    : await workflow({ action: "register", definition: imported });
  expect(registeredImport.receipt.outcome).toBe("success");
  await workflow({ action: "enable", id: imported.id });
  const autoStart = panel.getByRole("switch", { name: "Automatic start for " + imported.name, exact: true });
  await expect(autoStart).toBeChecked();
  await editFlow(imported.name).click();
  await expect(panel.getByRole("button", { name: "Save workflow", exact: true }))
    .toHaveAccessibleDescription("Saving turns off automatic start. Turn it back on in the flow list.");
  if (screenshots) {
    await capture("automatic-start-1440-light", 1440, 900, "light", "workflows-2420");
    await capture("automatic-start-640-dark", 640, 900, "dark", "workflows-2420");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator("html").evaluate(html => { html.dataset.theme = "light"; });
  }
  const reviewCard = panel.getByRole("region", { name: /^2\. Review notes/ });
  const reviewToggle = reviewCard.getByRole("button", { name: /^2\. Review notes/ });
  await expect(reviewToggle).toHaveAttribute("aria-expanded", "false");
  await expectMapFits();
  await map.getByRole("button", { name: "2. Review notes", exact: true }).click();
  await expect(reviewToggle).toBeFocused();
  await expect(reviewToggle).toHaveAttribute("aria-expanded", "true");
  await expect(reviewToggle).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await map.getByRole("button", { name: "1. Prepare notes for {{trigger.topic}}", exact: true }).press("Enter");
  const instructions = panel.getByRole("textbox", { name: "Instructions", exact: true });
  await instructions.focus();
  await instructions.press("Tab");
  await expect(panel.getByText("{{trigger.topic}}", { exact: true })).toBeFocused();
  await expect(map.locator("[data-highlighted]")).toHaveText([/Every 15 minutes/, /1\. Prepare notes for/]);
  await panel.getByRole("textbox", { name: "Approval title", exact: true }).fill("Review the summary");
  await save();
  await expect(editFlow(imported.name)).toBeVisible();
  await expect(autoStart).not.toBeChecked();
  const saveNotice = center.getByRole("listitem").filter({ hasText: "Workflow saved. Automatic start is off." });
  await expect(saveNotice).toBeVisible();
  await saveNotice.getByRole("button", { name: "Dismiss notification" }).click();
  const { workflow: editedImport } = await workflow({ action: "show", id: imported.id });
  expect(editedImport).toEqual({ ...imported, steps: [imported.steps[0], { ...imported.steps[1], title: "Review the summary" }, ...followUp] });
  await workflow({ action: "remove", id: imported.id });

  const buildName = "Recording summary";
  await panel.getByRole("button", { name: "New workflow", exact: true }).click();
  await expect(panel.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
  await panel.getByRole("textbox", { name: "Name", exact: true }).fill(buildName);
  await add("Add condition", "Folder arrival");
  await panel.getByRole("button", { name: "Choose folder", exact: true }).click();
  const folderPicker = page.getByRole("dialog", { name: "Choose folder", exact: true });
  await folderPicker.getByRole("button", { name: "Edit path", exact: true }).click();
  await folderPicker.getByRole("combobox", { name: "Folder path" }).fill(pluginFixture.folder + separator);
  await folderPicker.getByRole("combobox", { name: "Folder path" }).press("Enter");
  // Making a folder submits a form inside the editor's own form; the unfinished flow must stay open.
  await folderPicker.getByRole("button", { name: "New folder", exact: true }).click();
  await folderPicker.getByTestId("new-folder-name").fill("incoming");
  await folderPicker.getByTestId("new-folder-name").press("Enter");
  await expect(folderPicker.getByRole("option", { name: "incoming", exact: true })).toHaveAttribute("aria-selected", "true");
  await folderPicker.getByRole("button", { name: "Edit path", exact: true }).click();
  await folderPicker.getByRole("combobox", { name: "Folder path" }).fill(pluginFixture.folder + separator);
  await folderPicker.getByRole("combobox", { name: "Folder path" }).press("Enter");
  await folderPicker.getByTestId("folder-open").click();
  await expect(folderPicker).toBeHidden();
  await expect(panel.getByRole("textbox", { name: "Extensions" })).not.toHaveAttribute("aria-invalid", "true");
  await panel.getByRole("textbox", { name: "Extensions" }).fill(".wav, .m4a");
  const folder = panel.getByRole("textbox", { name: "Folder", exact: true });
  const folderPath = await folder.inputValue();
  await add("Add step", "Plugin operation");
  const operationPicker = panel.getByRole("button", { name: "Choose plugin operation" });
  await operationPicker.click();
  await page.getByRole("button", { name: "Draft notes", exact: true }).click();
  await expect(operationPicker).toBeFocused();
  await panel.getByRole("textbox", { name: "Draft location", exact: true }).fill("draft.md");
  await folder.fill("in");
  await expectSteadyLayout(panel.locator(".workflow-map-item"), () => folder.fill("가".repeat(160)));
  await folder.fill(folderPath);
  if (screenshots) await folder.fill("C:/Automation/Meetings/Incoming recordings");
  await operationPicker.click();
  await page.getByRole("textbox", { name: "Search operations" }).fill("normalize");
  await expect(page.getByRole("button", { name: /Prepare recording/ })).toBeVisible();
  await capture("operations-1440-light", 1440, 900, "light", "workflows-2420");
  await page.getByRole("button", { name: /Prepare recording/ }).click();
  await expect(operationPicker).toBeFocused();
  if (screenshots) await folder.fill(folderPath);
  const plugin = panel.getByRole("region", { name: /^1\. Prepare recording/ });
  const pluginName = plugin.getByRole("textbox", { name: "Recording name", exact: true });
  await pluginName.click();
  await pluginName.pressSequentially("{");
  const values = page.getByRole("dialog", { name: "Insert value", exact: true });
  await expect(values.getByRole("button", { name: "Start · name", exact: true })).toBeVisible();
  const editorCapture = (name, width, height, theme) => capture(name, width, height, theme, "workflows-2420");
  if (screenshots) {
    await values.getByRole("button", { name: "Start · name", exact: true }).click();
    await folder.fill("C:/Automation/Meetings/Incoming recordings");
    await pluginName.press("End");
    await pluginName.pressSequentially("{");
    await editorCapture("values-1440-light");
    await page.keyboard.press("Escape");
    await pluginName.fill("{{trigger.name}}");
    await folder.fill(folderPath);
  } else await values.getByRole("button", { name: "Start · name", exact: true }).click();
  await expect(pluginName).toHaveValue("{{trigger.name}}");
  const startCard = panel.getByRole("region", { name: /^Start condition/ }).getByRole("button", { name: /^Start condition/ });

  await add("Add step", "Approval step");
  const approvalText = panel.getByRole("textbox", { name: "Approval message" });
  await approvalText.fill("Confirm the notes for  before sending the summary.");
  await approvalText.press("Home");
  for (let i = 0; i < "Confirm the notes for ".length; i++) await approvalText.press("ArrowRight");
  const field = panel.locator(".workflow-input").filter({ has: page.getByRole("textbox", { name: "Approval message" }) });
  await field.getByRole("button", { name: "Insert value", exact: true }).click();
  await values.getByRole("button", { name: "1. Prepare recording · name", exact: true }).click();
  await expect(approvalText).toHaveValue(/^Confirm the notes for \{\{steps\.[^.]+\.name\}\} before sending the summary\.$/);
  await expect(approvalText).toBeFocused();
  const producer = map.getByRole("button", { name: "1. Prepare recording", exact: true });
  const highlighted = map.locator("[data-highlighted]");
  await producer.hover();
  await expect(highlighted).toHaveText([/On arrival in/, /1\. Prepare recording/, /2\. Approval step/]);
  await panel.getByRole("heading", { name: "Workflows", exact: true }).hover();
  await approvalText.press("Tab");
  const chip = field.getByText("1. Prepare recording · name", { exact: true });
  await expect(chip).toBeFocused();
  await expect(highlighted).toHaveText([/1\. Prepare recording/, /2\. Approval step/]);
  if (screenshots) {
    await startCard.press("Enter");
    const pluginToggle = plugin.getByRole("button", { name: "1. Prepare recording", exact: true });
    await pluginToggle.press("Enter");
    await expect(startCard).toHaveAttribute("aria-expanded", "false");
    await expect(pluginToggle).toHaveAttribute("aria-expanded", "false");
    await approvalText.focus();
    await approvalText.press("Tab");
    await expect(chip).toBeFocused();
    await panel.locator(".workflow-surface").evaluate(element => { element.scrollTop = 0; });
    await mapCapture("value-focus-1440-light");
    await pluginToggle.press("Enter");
    await startCard.press("Enter");
    await expect(folder).toBeVisible();
  }
  const workflowName = panel.getByRole("textbox", { name: "Name", exact: true });
  await folder.clear();
  await workflowName.clear();
  await panel.locator(".workflow-surface").evaluate(node => { node.scrollTop = 0; });
  await expectSteadyLayout(panel.locator(".workflow-editor input:visible, .workflow-editor textarea:visible"), save);
  await expect(workflowName).toBeFocused();
  await expect(folder).toHaveAttribute("aria-invalid", "true");
  await expect(folder).toHaveAccessibleDescription(/.+/);
  const visibleError = page.locator(".field-error-popover [role=alert]:visible");
  await expect(visibleError).toHaveCount(1);
  await expect(workflowName).toHaveAccessibleDescription(await visibleError.innerText());
  await folder.focus();
  await expect(visibleError).toHaveAttribute("id", await folder.getAttribute("aria-describedby"));
  await folder.fill(folderPath);
  await workflowName.fill(buildName);
  await save();
  const approvalTitle = panel.getByRole("textbox", { name: "Approval title", exact: true });
  await expect(approvalTitle).toBeFocused();
  await expect(approvalTitle).toHaveAttribute("aria-invalid", "true");
  await expect(approvalTitle).toHaveAccessibleDescription("Expected a non-empty single-line title");
  if (screenshots) {
    await folder.fill("C:/Automation/Meetings/Incoming recordings");
    await approvalTitle.scrollIntoViewIfNeeded();
    await editorCapture("validation-1440-light");
    await folder.fill(folderPath);
  }
  await approvalTitle.fill("Check recording");
  await add("Add step", "Assistant step");
  const newAssistantCard = panel.getByRole("region", { name: /^3\. Assistant step/ });
  await newAssistantCard.getByRole("button", { name: "Move step up" }).press("Enter");
  const movedAssistantCard = panel.getByRole("region", { name: /^2\. Assistant step/ });
  await expect(movedAssistantCard.getByRole("button", { name: "2. Assistant step", exact: true })).toBeFocused();
  await movedAssistantCard.getByRole("button", { name: "Move step down" }).press("Enter");
  await panel.getByRole("textbox", { name: "Instructions" }).fill("Summarize the reviewed meeting notes.");
  const output = panel.getByRole("textbox", { name: "Output path" });
  await output.fill("C:/Automation/Meeting notes and follow-up reports/{{trigger.name}}-summary.md");
  if (screenshots) {
    await output.blur();
    await folder.fill("C:/Automation/Meetings/Incoming recordings");
    await output.evaluate(element => element.scrollIntoView({ block: "center" }));
    await mapCapture("assistant-1440-light");
    await page.setViewportSize({ width: 640, height: 900 });
    await output.evaluate(element => element.scrollIntoView({ block: "center" }));
    await editorCapture("references-640-dark", 640, 900, "dark");
    await page.setViewportSize({ width: 1440, height: 900 });
    await folder.fill("C:/Automation/Meetings/Incoming recordings/Sample team/Weekly incoming materials");
    await panel.getByRole("region", { name: /^3\. Summarize/ }).getByRole("button", { name: /^3\. Summarize/ }).click();
    await startCard.press("Enter");
    await panel.locator(".workflow-surface").evaluate(element => { element.scrollTop = 0; });
    await page.mouse.move(0, 0);
    await editorCapture("editor-1440-light");
    await editorCapture("editor-1440-dark", 1440, 900, "dark");
    await editorCapture("editor-1920-light", 1920, 1080);
    await mapCapture("editor-1440-light");
    await mapCapture("editor-1440-dark", 1440, 900, "dark");
    await mapCapture("editor-1920-light", 1920, 1080);
    await editorCapture("editor-640-light", 640, 900);
    await pluginName.focus();
    await editorCapture("editor-640-dark", 640, 900, "dark");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator("html").evaluate(html => { html.dataset.theme = "light"; });
    await startCard.press("Enter");
    await folder.fill(folderPath);
  }
  await save();
  await expect(editFlow(buildName)).toBeVisible();
  const { workflows: registered } = await workflow({ action: "list" });
  const { id: builtId } = registered.find(item => item.name === buildName);
  const { workflow: built } = await workflow({ action: "show", id: builtId });
  expect(built.steps.map(step => step.kind)).toEqual(["plugin", "approval", "assistant"]);
  expect(built.steps[0].input).toEqual({ name: "{{trigger.name}}" });
  expect(built.steps[1].message).toMatch(/^Confirm the notes for \{\{steps\.[^.]+\.name\}\} before sending the summary\.$/);
  expect(built.steps[2].output).toContain("{{trigger.name}}");
  if (screenshots) {
    await page.evaluate(prefix => localStorage.setItem(prefix + ".uiLanguage", "ko"), brand.storagePrefix);
    await page.reload();
    await activity.getByRole("button", { name: "업무 흐름", exact: true }).click();
    const koreanEditor = page.getByRole("tabpanel", { name: "업무 흐름" });
    await koreanEditor.getByRole("region", { name: buildName, exact: true }).getByRole("button", { name: buildName, exact: true }).click();
    await koreanEditor.getByRole("textbox", { name: "폴더", exact: true }).fill("C:/Automation/Meetings/Incoming recordings");
    await koreanEditor.getByRole("region", { name: /^1\. Prepare recording/ }).getByRole("button", { name: /^1\. Prepare recording/ }).click();
    await koreanEditor.getByRole("region", { name: /^2\. Check recording/ }).getByRole("button", { name: /^2\. Check recording/ }).click();
    await koreanEditor.locator(".workflow-surface").evaluate(element => { element.scrollTop = 0; });
    await editorCapture("editor-ko-640-light", 640, 900);
    await editorCapture("editor-ko-640-dark", 640, 900, "dark");
    const koMap = koreanEditor.getByRole("region", { name: "흐름 지도", exact: true });
    const disclosure = koMap.getByRole("button", { name: "흐름 지도 · 3단계", exact: true });
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await mapCapture("editor-ko-640-closed-light", 640, 900);
    await disclosure.press("Enter");
    await expect(koMap.getByRole("button", { name: "2. Check recording", exact: true })).toBeVisible();
    await mapCapture("editor-ko-640-open-light", 640, 900);
    await mapCapture("editor-ko-640-open-dark", 640, 900, "dark");
    await koMap.getByRole("button", { name: "2. Check recording", exact: true }).press("Enter");
    await expect(koreanEditor.getByRole("textbox", { name: "승인 제목", exact: true })).toBeVisible();
    const sixSteps = { ...built, id: "map-layout-sample", name: "주간 회의 기록 승인", steps: [...built.steps,
      { id: "review-timeline", kind: "approval", title: "누락된 녹음과 이전 회의에서 이어진 결정 사항을 함께 확인" },
      { id: "check-followup", kind: "approval", title: "담당자별 후속 항목 검토" },
      { id: "share", kind: "approval", title: "공유 전 최종 확인" }] };
    await workflow({ action: "register", definition: sixSteps });
    await koreanEditor.getByRole("button", { name: "돌아가기: 흐름", exact: true }).click();
    const confirmDiscard = page.getByRole("dialog", { name: `“${buildName}”의 변경 사항을 버릴까요?`, exact: true });
    await expect(confirmDiscard).toBeVisible();
    await mapCapture("discard-ko-1440-light");
    await confirmDiscard.getByRole("button", { name: "버리고 닫기" }).click();
    await koreanEditor.getByRole("button", { name: sixSteps.name, exact: true }).click();
    await koreanEditor.getByRole("textbox", { name: "폴더", exact: true }).fill("C:/Automation/Meetings/Incoming recordings");
    await mapCapture("six-steps-ko-1440-light");
    await mapCapture("six-steps-ko-1440-dark", 1440, 900, "dark");
    await workflow({ action: "remove", id: sixSteps.id });
    await page.evaluate(prefix => localStorage.removeItem(prefix + ".uiLanguage"), brand.storagePrefix);
    await page.reload();
    await page.setViewportSize({ width: 1440, height: 900 });
    await open.click();
  }

  // Remove the Assistant step, then exercise the two remaining steps through the normal run flow.
  await editFlow(buildName).click();
  const assistantCard = panel.getByRole("region", { name: /^3\. Summarize/ });
  await assistantCard.getByRole("button", { name: /^3\. Summarize/ }).press("Enter");
  await assistantCard.getByRole("button", { name: "Choose folder" }).click();
  await folderPicker.getByRole("button", { name: "Edit path", exact: true }).click();
  await folderPicker.getByRole("combobox", { name: "Folder path" }).fill(pluginFixture.folder + separator);
  await folderPicker.getByTestId("folder-open").click();
  await expect(assistantCard.getByRole("textbox", { name: /Folders/ })).toHaveValue(folderPath);
  const references = assistantCard.getByRole("textbox", { name: /References/ });
  await references.fill("{{trigger.name}}");
  await assistantCard.locator(".workflow-input").filter({ has: page.getByRole("textbox", { name: /References/ }) }).getByRole("button", { name: "Choose file" }).click();
  const referencePicker = page.getByRole("dialog", { name: "Choose file" });
  await expect(referencePicker.getByRole("button", { name: "New folder", exact: true })).toHaveCount(0);
  await referencePicker.getByRole("option", { name: /sample\.wav/ }).click();
  await referencePicker.getByTestId("folder-open").click();
  await expect(references).toHaveValue("{{trigger.name}}\n" + pluginFixture.folder + separator + "sample.wav");
  // The editor passes no folder lists. The save window shows the opened folder by itself.
  await openFolderPicker(page);
  await page.getByTestId("folder-path").fill(pluginFixture.folder + separator);
  await page.getByTestId("folder-open").click();
  await expect(page.getByTestId("sidebar").getByTestId("folder")).toHaveCount(1);
  // The save window changes only the path: the value in the name stays, and no file is made.
  const outputPath = assistantCard.getByRole("textbox", { name: "Output path" });
  const chooseOutput = assistantCard.getByRole("button", { name: "Choose…", exact: true });
  await outputPath.fill(pluginFixture.folder + separator + "{{trigger.name}}-summary.md");
  await chooseOutput.click();
  const outputWindow = page.getByRole("dialog", { name: "Output path", exact: true });
  const outputName = outputWindow.getByTestId("new-file-name");
  await expect(outputName).toHaveValue("{{trigger.name}}-summary.md");
  await expect(outputWindow.getByTestId("new-file-directory")).toHaveAttribute("title", pluginFixture.folder);
  await outputWindow.getByRole("button", { name: "Up", exact: true }).click();
  const outputParent = pluginFixture.folder.slice(0, pluginFixture.folder.lastIndexOf(separator));
  await expect(outputWindow.getByTestId("new-file-directory")).toHaveAttribute("title", outputParent);
  await outputWindow.getByRole("region", { name: "Favorites", exact: true }).getByRole("button").click();
  await expect(outputWindow.getByTestId("new-file-directory")).toHaveAttribute("title", pluginFixture.folder);
  await outputWindow.getByRole("button", { name: "Up", exact: true }).click();
  await expect(outputWindow.getByTestId("new-file-directory")).toHaveAttribute("title", outputParent);
  await outputName.press("Enter");
  await expect(outputWindow).toBeHidden();
  await expect(outputPath).toHaveValue(outputParent + separator + "{{trigger.name}}-summary.md");
  await expect(chooseOutput).toBeFocused();
  // An existing file can be the output, as a run writes over it.
  await outputPath.fill(pluginFixture.folder + separator);
  await chooseOutput.click();
  await outputWindow.getByRole("option", { name: "meeting-notes.md", exact: true }).click();
  await outputWindow.getByRole("button", { name: "Select", exact: true }).click();
  await expect(outputPath).toHaveValue(pluginFixture.folder + separator + "meeting-notes.md");
  await assistantCard.getByRole("button", { name: "Remove step" }).press("Enter");
  await panel.getByRole("button", { name: "Back to Flows" }).click();
  const discard = page.getByRole("dialog", { name: `Discard changes to “${buildName}”?`, exact: true });
  await discard.getByRole("button", { name: "Cancel" }).click();
  await expect(assistantCard).toHaveCount(0);
  await panel.getByRole("button", { name: "Save and run" }).click();
  const buildRun = panel.getByRole("button", { name: "Run " + buildName, exact: true });
  await page.getByRole("dialog", { name: "Run " + buildName, exact: true }).getByRole("button", { name: "Cancel" }).click();
  await expect(buildRun).toBeVisible();
  await buildRun.click();
  const runDialog = page.getByRole("dialog", { name: "Run " + buildName, exact: true });
  await runDialog.getByRole("textbox", { name: "Name", exact: true }).fill("Monday");
  await runDialog.getByRole("button", { name: "Run workflow", exact: true }).click();
  await panel.getByRole("button", { name: "Back to Runs", exact: true }).click();
  await expect(waiting.getByText("Check recording", { exact: true })).toBeVisible();
  await expect(waiting.getByText("Confirm the notes for Monday before sending the summary.")).toBeVisible();
  await editFlow(buildName).click();
  const lastResults = panel.locator("details").filter({ has: page.getByText("Last result", { exact: true }) });
  await expect(lastResults).toHaveCount(2);
  const pluginResult = plugin.locator("details");
  const approvalResult = panel.getByRole("region", { name: /^2\. Check recording/ }).locator("details");
  for (const result of [pluginResult, approvalResult]) await result.getByText("Last result", { exact: true }).click();
  await expect(pluginResult.getByText("Succeeded", { exact: true })).toBeVisible();
  await expect(pluginResult.locator("time")).toHaveAttribute("datetime", /^\d{4}-/);
  await expect(approvalResult.getByText("Waiting for approval", { exact: true })).toBeVisible();
  await expect(approvalResult.getByText("Confirm the notes for Monday before sending the summary.")).toBeVisible();
  const report = pluginResult.getByRole("button", { name: /meeting-notes\.md$/ });
  if (screenshots) {
    await startCard.press("Enter");
    if (await center.getAttribute("data-presentation") !== "closed") await bell.click();
    await panel.locator(".workflow-surface").evaluate(element => { element.scrollTop = 0; });
    const path = await report.textContent();
    await report.evaluate(element => { element.textContent = "C:/Automation/Meetings/meeting-notes.md"; });
    try { await mapCapture("last-result-1440-light"); }
    finally { await pluginResult.getByRole("button", { name: /meeting-notes\.md$/ }).evaluate((element, value) => { element.textContent = value; }, path); }
  }
  const outputTab = page.getByRole("tab", { name: /meeting-notes\.md/ });
  const closeOutput = page.getByRole("button", { name: "Close meeting-notes.md", exact: true });
  const groups = page.locator("[data-editor-group]");
  await page.setViewportSize({ width: 640, height: 900 });
  await report.click();
  await expect(outputTab).toHaveAttribute("aria-selected", "true");
  await expect(panel).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 900 });
  // A document already in the workflow group stays there even when splitting is possible.
  await open.click();
  await report.click();
  await expect(outputTab).toHaveAttribute("aria-selected", "true");
  await expect(groups).toHaveCount(1);
  await closeOutput.press("Enter");
  await expect(outputTab).toHaveCount(0);
  await panel.getByRole("button", { name: "Remove workflow", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "Remove “" + buildName + "”?" });
  await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(confirm).toContainText("Active runs continue with the definition they started with.");
  await confirm.getByRole("button", { name: "Remove workflow" }).click();
  await expect(editFlow(buildName)).toBeHidden();
  await expect(waiting.getByRole("button", { name: /meeting-notes\.md$/ })).toBeVisible();
  await waiting.getByRole("button", { name: "Run details", exact: true }).click();
  const steps = panel.getByRole("region", { name: "Steps", exact: true });
  const review = panel.getByRole("region", { name: "Check recording", exact: true });
  const headingStyle = node => {
    const { fontSize, fontWeight, color } = getComputedStyle(node);
    return [fontSize, fontWeight, color];
  };
  const stepTitle = await steps.getByRole("heading", { name: "Steps", exact: true }).evaluate(headingStyle);
  for (const selector of [".workflow-map-title", ".workflow-map-toggle"]) {
    expect(await map.locator(selector).evaluate(headingStyle)).toEqual(stepTitle);
  }
  await expect(map.locator(".workflow-map-title")).toHaveCSS("border-bottom-width", "0px");
  await expect(review.getByText("Confirm the notes for Monday before sending the summary.")).toBeVisible();
  await expect(review.getByRole("button", { name: /meeting-notes\.md$/ })).toBeVisible();
  const message = steps.getByText("Confirm the notes for Monday before sending the summary.");
  await expect(message).toBeHidden();
  expect(await steps.ariaSnapshot()).toContain("Waiting for approval");
  await steps.getByText("Check recording", { exact: true }).click();
  await expect(message).toBeVisible();
  await review.getByRole("button", { name: /meeting-notes\.md$/ }).click();
  await expect(groups).toHaveCount(2);
  await expect(groups.last()).toHaveAttribute("data-focused", "true");
  await expect(groups.last().getByRole("tab", { name: /meeting-notes\.md/ })).toHaveAttribute("aria-selected", "true");
  await expect(review).toBeVisible();
  const cancelRun = panel.getByRole("button", { name: "Cancel run", exact: true });
  const back = panel.getByRole("button", { name: "Back to Runs", exact: true });
  const middle = async locator => {
    const { y, height } = await locator.boundingBox();
    return y + height / 2;
  };
  const headerY = await middle(back);
  for (const control of [cancelRun, panel.locator("header").getByText("Waiting for approval", { exact: true })]) {
    expect(Math.abs(await middle(control) - headerY)).toBeLessThan(2);
  }
  await expectMapFits();
  await closeOutput.press("Enter");
  await expect(outputTab).toHaveCount(0);
  await map.getByRole("button", { name: /^1\./ }).click();
  // Start with Workflows on the right and an unrelated document on the left.
  await openPath(page, pluginFixture.document);
  const workflowTab = page.getByRole("tab", { name: "Workflows", exact: true });
  await workflowTab.click();
  await workflowTab.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open to the right", exact: true }).click();
  await expect(groups).toHaveCount(2);
  await panel.getByRole("region", { name: "Steps", exact: true }).getByRole("button", { name: /meeting-notes\.md$/ }).click();
  await expect(groups.first().getByRole("tab", { name: /meeting-notes\.md/ })).toHaveAttribute("aria-selected", "true");
  await expect(review).toBeVisible();
  await workflowTab.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to other group", exact: true }).click();
  await review.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(map.getByText("Succeeded", { exact: true })).toHaveCount(2);
  await panel.getByRole("button", { name: "Back to Runs", exact: true }).click();
  await expect(runs.getByRole("button", { name: buildName, exact: true })).toBeVisible();
  await expect.poll(async () => (await workflow({ action: "runs", id: builtId })).runs[0]?.state).toBe("succeeded");

  await panel.getByRole("button", { name: "Run Meeting notes", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Run Meeting notes", exact: true });
  await expect(form.getByRole("textbox", { name: "Name", exact: true })).toBeVisible();
  await capture("inputs-1440-light");
  await form.getByRole("button", { name: "File Choose file", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Choose file", exact: true });
  await picker.getByRole("button", { name: "Edit path", exact: true }).click();
  await picker.getByRole("combobox", { name: "File path" }).fill(pluginFixture.folder + separator);
  await picker.getByRole("option", { name: /sample\.wav/ }).click();
  await picker.getByTestId("folder-open").click();
  await expect(form.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("sample");
  await form.getByRole("textbox", { name: "Name", exact: true }).fill("Weekly review");
  await form.getByRole("button", { name: "Run workflow", exact: true }).click();
  await expect(form).toBeHidden();
  await expect(panel.getByRole("heading", { name: "Run details" })).toBeFocused();
  await expect(panel.getByText(/elapsed$/)).toBeVisible();
  await panel.getByRole("button", { name: "Back to Runs", exact: true }).click();
  await expect(waiting.getByText(approval.title, { exact: true })).toBeVisible();
  await expect(runs.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await expect(runs.getByRole("button", { name: "Reject", exact: true })).toHaveCount(0);
  await expect(runs.getByRole("button", { name: "Cancel run", exact: true })).toBeVisible();
  const meetingRun = runs.locator(".shared-row").filter({ has: page.getByRole("button", { name: "Meeting notes", exact: true }) });
  await expect(meetingRun.getByText("sample.wav", { exact: true })).toBeVisible();
  await expect(meetingRun.getByText("Step 2 of 2")).toBeVisible();
  await expect(meetingRun.getByText(/elapsed$/)).toBeVisible();
  await expect(meetingRun.locator("time")).toHaveText(/^\d{1,2}:\d{2} [AP]M$/);
  await expect(card).toHaveCount(1);
  const { runs: started } = await workflow({ action: "runs", id: definition.id });
  const { run } = await workflow({ action: "run-show", run: started[0].id });
  expect(run.trigger).toEqual({ name: "Weekly review", file: pluginFixture.folder + separator + "sample.wav" });
  await bell.click();
  await capture("list-1440-light");
  await capture("list-1440-dark", 1440, 900, "dark");
  await capture("list-1920-light", 1920, 1080);
  await waiting.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(meetingRun.getByText("Succeeded", { exact: true })).toBeVisible();
  await expect(waiting).toBeHidden();
  await expect(bell).toHaveAccessibleDescription("Notifications: none");
  await runs.getByRole("button", { name: "Meeting notes", exact: true }).click();
  await map.getByRole("button", { name: "1. Prepare recording" }).click();
  await expect(steps.getByText("Step input", { exact: true })).toBeVisible();
  await expect(steps.getByText("Step result", { exact: true })).toBeVisible();
  const stepName = await steps.getByText("Prepare recording", { exact: true }).evaluate(headingStyle);
  expect(stepName).toEqual(["14px", "400", stepTitle[2]]);
  expect(parseFloat(stepTitle[0])).toBeGreaterThan(parseFloat(stepName[0]));
  expect(await map.getByText("1. Prepare recording", { exact: true }).evaluate(headingStyle)).toEqual(stepName);
  for (const label of ["Step input", "Step result"]) {
    const detail = await steps.getByText(label, { exact: true }).evaluate(headingStyle);
    expect(parseFloat(detail[0])).toBeLessThan(parseFloat(stepName[0]));
  }
  const recordedNames = steps.getByText("Weekly review", { exact: true });
  await expect(recordedNames.first()).toBeVisible();
  await expect(recordedNames.nth(1)).toBeVisible();
  await expect(map.getByText("Succeeded", { exact: true })).toHaveCount(2);
  await expect(map.getByText("1. Prepare recording", { exact: true })).toBeVisible();
  await expect(steps.getByText("Prepare recording", { exact: true })).toBeVisible();
  await expect(map.getByText(approval.title, { exact: false })).toBeVisible();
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
    stepCount: 3 + followUp.length, stepNumber: 3, startedAt: timestamp, title: "Summarize the approved notes",
    state: "running", createdAt: timestamp, queuedAt: timestamp, assistant: { conversationId: assistantId, waitingFor: "permission" } };
  const preparing = { id: "prepare-run", workflow: "meeting", name: "Meeting notes", step: "prepare", operation,
    stepCount: 2, stepNumber: 1, state: "running", startedAt: timestamp, createdAt: timestamp, queuedAt: timestamp };
  const mockRuns = route => {
    const { action, run } = route.request().postDataJSON();
    if (action === "runs") return route.fulfill({ json: { receipt, runs: [assistantRun, preparing, ...before] } });
    if (action === "run-show" && run === assistantRun.id) {
      return route.fulfill({ json: { receipt, run: { ...assistantRun, trigger: {}, definition: { steps: [
        { id: "prepare", kind: "plugin", operation }, approval, { ...assistantStep, prompt: "Summarize the approved notes" },
        ...followUp,
      ] }, steps: [
        { id: "prepare", state: "succeeded", startedAt: timestamp, endedAt: timestamp },
        { id: approval.id, state: "succeeded", title: approval.title, startedAt: timestamp, endedAt: timestamp },
        { id: assistantStep.id, state: "running", assistant: assistantRun.assistant, startedAt: timestamp },
        ...followUp.map(({ id }) => ({ id, state: "queued" })),
      ] } } });
    }
    return route.continue();
  };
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
  await expect(runs.getByText("Prepare recording", { exact: true })).toBeVisible();
  await expect(runs.getByText("Summarize the approved notes", { exact: true })).toBeVisible();
  await expect(waiting.getByText("Permission request", { exact: true })).toBeVisible();
  await expect(card).toHaveCount(1);
  if (await center.getAttribute("data-presentation") !== "closed") await bell.click();
  await capture("assistant-waiting-1440-light");
  await capture("assistant-waiting-1440-dark", 1440, 900, "dark");
  if (screenshots) await page.locator("html").evaluate(html => { html.dataset.theme = "light"; });
  await runs.getByRole("button", { name: "Meeting summary", exact: true }).click();
  await expect(steps.getByRole("button", { name: "Open conversation", exact: true })).toBeVisible();
  await expect(map.getByRole("button", { name: "3. Summarize the approved notes" })).toBeVisible();
  await expectMapFits();
  const progress = await steps.ariaSnapshot();
  for (const state of ["Succeeded", "Running", "Queued"]) expect(progress).toContain(state);
  await expect(steps.getByText("Summarize the approved notes", { exact: true })).toBeVisible();
  if (screenshots) {
    await expect(map.getByRole("button", { name: "1. Prepare recording" })).toBeVisible();
    await capture("step-icons-1440", 1440, 900, "light", "workflows-2505");
  }
  await panel.getByRole("button", { name: "Back to Runs", exact: true }).click();
  await assistantWait.click();
  const assistantPanel = page.getByTestId("assistant-panel");
  await expect(assistantPanel.getByText("Use the meeting notes?", { exact: true })).toBeVisible();
  await assistantPanel.getByRole("button", { name: "Close assistant", exact: true }).click();
  await page.unroute("**/api/workflows", mockRuns);
  await expect(assistantWait).toBeHidden();
  await workflow({ action: "remove", id: "summary" });

  const clean = async () => {
    if (screenshots) await workflow({ action: "cancel", run: second.id });
    await workflow({ action: "remove", id: definition.id });
    await post("/api/plugins", { action: "unregister", id: "fixture.workflow" });
  };

  if (await center.getAttribute("data-presentation") !== "closed") await bell.click();
  const failed = { id: "unavailable", name: "Recording check", steps: [
    { id: "prepare", kind: "plugin", operation, input: { name: "Unavailable recording" } },
  ] };
  await workflow({ action: "register", definition: failed });
  await workflow({ action: "start", id: failed.id });
  await runs.getByRole("button", { name: failed.name, exact: true }).click();
  await expect(panel.getByRole("region", { name: "Steps" }).getByText(/Plugin operation failed/)).toBeVisible();
  await expect(map.getByText("1. Prepare recording", { exact: true })).toBeVisible();
  expect(await steps.ariaSnapshot()).toContain("Failed");
  await capture("detail-failed-1440-light");
  if (!screenshots) {
    await panel.getByRole("button", { name: "Back to Runs", exact: true }).click();
    await waiting.getByRole("button", { name: "Run details", exact: true }).click();
    await panel.getByRole("region", { name: approval.title, exact: true }).getByRole("button", { name: "Reject" }).click();
    await expect(map.getByText("Cancelled", { exact: true })).toBeVisible();
    await expect.poll(async () => (await workflow({ action: "run-show", run: second.id })).run.state).toBe("cancelled");
    await workflow({ action: "remove", id: failed.id });
    await clean();
    return;
  }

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
