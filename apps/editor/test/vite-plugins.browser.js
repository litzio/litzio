async (page, { closeSettingsDialog, expect, pluginFixture, screenshots, openFolderPicker, brand }) => {
  // The window starts observing its screens every 2 s when it loads. An interval registered
  // before the clock keeps running on real time, so the paused read counts below would race it.
  await page.clock.install();
  await page.reload();
  const settingsEntry = page.getByRole("button", { name: "Settings", exact: true });
  const settingsModal = page.getByTestId("settings-dialog");
  await settingsEntry.click();
  const originalViewport = page.viewportSize();
  await page.setViewportSize({ width: 1440, height: 900 });
  const origin = await page.evaluate(() => location.origin);
  const headers = { Connection: "close", Origin: origin };
  const managePlugin = async data => {
    const response = await page.request.post(origin + "/api/plugins", { headers, data });
    expect(response.ok()).toBe(true);
    expect((await response.json()).receipt.outcome).toBe("success");
  };
  const activityBar = page.getByTestId("activity-bar");
  const installedScreen = activityBar.getByRole("button", { name: "Vite fixture", exact: true, includeHidden: true });
  const installedPlugin = page.getByRole("region", { name: "Vite fixture", exact: true });
  const initialPlugins = page.waitForResponse(response => response.url() === origin + "/api/plugins" && response.request().method() === "GET");
  await page.getByRole("button", { name: "Plugins", exact: true }).click();
  await initialPlugins;
  await page.evaluate(() => {
    window.__pluginRefreshFocusEvents = [];
    window.addEventListener("focus", event => window.__pluginRefreshFocusEvents.push(event.type));
    document.addEventListener("visibilitychange", event => window.__pluginRefreshFocusEvents.push(event.type));
  });
  // Both lists observe Host changes from an external HTTP client without window activity.
  await managePlugin({ action: "install", directory: pluginFixture.directory });
  try {
    expect((await (await page.request.post(origin + "/api/plugin-screens", { headers, data: { action: "screens", screenCode: false } })).json()).screens)
      .toEqual(expect.arrayContaining([expect.objectContaining({ title: "Vite fixture" })]));
    await expect(installedScreen).toBeVisible();
    await expect(installedPlugin).toBeVisible();
    const setBadge = input => managePlugin({action:"screen-invoke", plugin:"fixture.vite", operation:"fixture.vite.badge", input});
    for (const clear of [{count:0}, {}]) {
      await setBadge({count:3});
      await expect(activityBar.getByRole("button", {name:"Vite fixture · 3", exact:true, includeHidden:true})).toBeVisible();
      await setBadge(clear);
      await expect(installedScreen).toBeVisible();
    }
  } finally {
    await managePlugin({ action: "unregister", id: "fixture.vite" });
  }
  await expect(installedScreen).toHaveCount(0);
  await expect(installedPlugin).toHaveCount(0);

  await closeSettingsDialog(page);

  // This scenario uses a real Host; preceding scenarios can remember mocked threads.
  const forgetConversation = () => page.evaluate(key => localStorage.removeItem(key), brand.storagePrefix + ".assistantConversation.v2");
  await forgetConversation();
  await page.keyboard.press("Control+Shift+Y");
  const assistant = page.getByTestId("assistant-panel");
  const message = assistant.getByRole("textbox", { name: "Message assistant" });
  const stop = assistant.getByRole("button", { name: "Stop response", exact: true });
  await assistant.getByRole("button", { name: "AI provider settings", exact: true }).click();
  await page.getByRole("menuitem", { name: "Codex", exact: true }).click();
  await message.fill("Install fixture from: " + pluginFixture.directory);
  await assistant.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(stop).toBeVisible();
  await expect.poll(async () => (await (await page.request.get(origin + "/api/plugins", { headers })).json()).plugins.some(plugin => plugin.id === "fixture.vite" && plugin.enabled)).toBe(true);
  await expect(installedScreen).toBeVisible();
  await settingsEntry.click();
  await settingsModal.getByRole("button", { name: "Plugins", exact: true }).click();
  await expect(installedPlugin).toBeVisible();
  await closeSettingsDialog(page);
  await expect(stop).toBeVisible(); // The fake provider leaves the turn running.
  await installedScreen.click();
  const workspace = page.getByTestId("view-workspace");
  await workspace.getByRole("button", { name: "Count: 0", exact: true }).click();
  // A periodic list alone cannot prove the stop notification reached the window.
  await page.evaluate(() => window.addEventListener("plugins-changed", () => { window.__stopRefresh = true; }, { once: true }));
  const refreshOnStop = page.waitForResponse(response => response.url() === origin + "/api/plugin-screens"
    && response.request().postDataJSON()?.screenCode === false); // The window checks the open screen’s revision.
  await stop.click();
  await expect(assistant.getByText("Stopped", { exact: true })).toBeVisible();
  await refreshOnStop;
  await page.waitForFunction(() => window.__stopRefresh);
  await expect(workspace.getByRole("button", { name: "Count: 1", exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.__pluginRefreshFocusEvents)).toEqual([]);
  await assistant.getByRole("button", { name: "Close assistant" }).click();

  const sidebar = page.getByTestId("sidebar");
  const startCircuit = workspace.getByRole("button", { name: "New circuit…" });
  const folderPicker = page.getByRole("dialog", { name: "Choose folder", exact: true });
  const circuitDialog = page.getByRole("dialog", { name: "New circuit", exact: true });
  const circuitName = circuitDialog.getByRole("textbox", { name: "New file name" });
  const destination = circuitDialog.getByRole("combobox", { name: "Location" });
  const separator = pluginFixture.folder.includes("\\") ? "\\" : "/";
  const circuitFolder = pluginFixture.folder + separator + "circuits";
  const picked = workspace.locator("output");
  await expect(sidebar.getByTestId("folder")).toHaveCount(0);
  await startCircuit.focus();
  await page.keyboard.press("Enter");
  await expect(circuitName).toBeFocused();
  await expect(destination).toHaveValue("");
  await expect(circuitDialog.getByRole("button", { name: "Create" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(picked).toHaveText("null");
  await expect(startCircuit).toBeFocused();
  const retryCircuit = workspace.getByRole("button", { name: "Choose circuit twice" });
  await retryCircuit.click();
  await circuitDialog.getByRole("button", { name: "Choose…" }).click();
  await folderPicker.getByRole("button", { name: "Edit path", exact: true }).click();
  await folderPicker.getByTestId("folder-path").fill(circuitFolder + separator);
  await expect(folderPicker.getByTestId("folder-open")).toBeEnabled();
  await folderPicker.getByTestId("folder-open").click();
  await expect(circuitDialog.getByRole("button", { name: "Choose…" })).toBeFocused();
  await expect(circuitName).toHaveValue("circuit");
  await expect(destination).toHaveValue(circuitFolder);
  await circuitName.fill("retry-circuit");
  await circuitName.press("Enter");
  await expect(circuitName).toHaveValue("retry-circuit.litzsim");
  await expect(destination).toHaveValue(circuitFolder);
  await expect(circuitName).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(circuitDialog).toBeHidden();
  await expect(picked).toHaveText("null");
  await expect(retryCircuit).toBeFocused();
  await expect(sidebar.getByTestId("folder")).toHaveCount(0);
  await openFolderPicker(page);
  await page.getByTestId("folder-path").fill(circuitFolder + separator);
  await page.getByTestId("folder-open").click();
  await expect(sidebar.getByTestId("folder")).toHaveCount(1);
  await startCircuit.click();
  await expect(destination).toHaveValue(circuitFolder);
  await expect(circuitName).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(circuitName).toHaveAccessibleDescription("A file or folder with this name already exists.");
  await expect(circuitName).toBeFocused();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("copy.LITZSIM");
  await page.keyboard.press("Enter");
  await expect(picked).toHaveText(JSON.stringify({ path: circuitFolder + separator + "copy.litzsim", kind: "newFile" }));
  await expect(startCircuit).toBeFocused();

  await startCircuit.click();
  await circuitName.fill("nested/circuit");
  await circuitName.press("Enter");
  await expect(circuitName).toHaveAccessibleDescription("Enter a file name without a directory path.");
  if (separator === "\\") {
    await circuitName.fill("회로?");
    await circuitName.press("Enter");
    await expect(circuitName).toHaveAccessibleDescription("Windows does not allow this file name.");
    await expect(circuitName).toHaveValue("회로?");
    await expect(picked).toHaveText("");
  }
  await circuitName.fill("circuit.");
  await circuitName.press("Enter");
  await expect(picked).toHaveText(JSON.stringify({ path: circuitFolder + separator + "circuit..litzsim", kind: "newFile" }));

  const newDocumentButton = sidebar.getByRole("button", { name: "New document…", exact: true });
  await newDocumentButton.click();
  const documentName = sidebar.getByRole("textbox", { name: "New document name", exact: true });
  await documentName.fill("nested/circuit");
  await documentName.press("Enter");
  await expect(documentName).toHaveAccessibleDescription("Enter a file name without a directory path.");
  await documentName.fill("circuit.");
  await documentName.press("Enter");
  await expect(page.getByRole("tab", { name: "circuit..md", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close circuit..md", exact: true }).click();
  await startCircuit.click();
  await page.keyboard.press("Escape");
  await expect(picked).toHaveText("null");

  if (screenshots) {
    const preference = (key, value) => page.evaluate(({key, value}) => {
      localStorage.setItem(key, value);
      window.dispatchEvent(new StorageEvent("storage", {key, storageArea: localStorage}));
    }, {key:brand.storagePrefix + "." + key, value});
    for (const [width, theme, language] of [[1440, "light", "en"], [1440, "dark", "ko"], [640, "dark", "ko"]]) {
      await preference("uiLanguage", language);
      await preference("theme", theme);
      await page.setViewportSize({ width, height: 900 });
      const capture = async (kind, dialog) => {
        await expect(dialog.getByTestId("new-file-name")).toBeFocused();
        await dialog.screenshot({ path: `tmp/new-file-picker-2098/${kind}-${width}-${theme}.png`, animations:"disabled" });
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
      };
      await startCircuit.click();
      await capture("plugin", circuitDialog);
      await page.keyboard.press("Control+Slash");
      await page.getByRole("combobox").filter({visible:true}).fill("> New document");
      await page.getByRole("option", { name: language === "ko" ? "새 문서…" : "New document…", exact:true }).click();
      await capture("document", page.getByRole("dialog").filter({has:page.getByTestId("new-file-name")}));
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await preference("uiLanguage", "en");
    await preference("theme", "light");
  }
  const examples = circuitFolder + separator + "examples";
  await sidebar.locator(`[role="treeitem"][data-path=${JSON.stringify(examples)}]`).click();
  const notes = examples + separator + "notes.md";
  await sidebar.locator(`[role="treeitem"][data-path=${JSON.stringify(notes)}]`).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open to the right", exact: true }).click();
  await expect(page.getByRole("tab", { name: "notes.md", exact: true })).toBeVisible();
  await startCircuit.click();
  await expect(destination).toHaveValue(examples);
  await page.keyboard.press("Escape");
  await expect(picked).toHaveText("null");
  await page.getByRole("button", { name: "Close notes.md", exact: true }).click();
  await sidebar.getByTestId("folder").getByRole("button", { name: "More actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Close folder", exact: true }).click();
  await forgetConversation();
  // Keep the plugin mounted alongside Workflows. Only approval polling continues while hidden.
  const definitions = page.waitForResponse(response => response.url() === origin + "/api/workflows"
    && response.request().postDataJSON().action === "list");
  await activityBar.getByRole("button", { name: "Workflows", exact: true }).click();
  await definitions;
  await expect(page.getByRole("tabpanel", { name: "Workflows" })).toBeVisible();
  const visibility = value => page.evaluate(value => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, value);
  const reads = [];
  const record = request => {
    if (request.url() === origin + "/api/workflows") reads.push(request.postDataJSON().action);
    if (request.url() === origin + "/api/plugin-screens" && request.postDataJSON().screenCode === false) reads.push("observe");
  };
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 500)));
  try {
    await visibility("hidden");
    page.on("request", record);
    await managePlugin({ action: "unregister", id: "fixture.vite" });
    await page.clock.fastForward(14999);
    expect(reads).toEqual([]);
    await page.clock.fastForward(1);
    await expect.poll(() => reads.slice()).toEqual(["runs"]);
    await visibility("visible");
    await expect.poll(() => reads.slice().sort()).toEqual(["list", "observe", "runs", "runs"]);
    await expect(workspace).toContainText("Unavailable");
  } finally {
    page.off("request", record);
    await page.clock.resume();
  }
  await page.getByRole("button", { name: "Close Workflows", exact: true }).click();
  await page.setViewportSize(originalViewport);
  await page.reload();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Plugins", exact: true }).click();
  await page.getByRole("tab", { name: "Other sources", exact: true }).click();
  await page.getByRole("button", { name: "More ways to add", exact: true }).click();
  await page.getByRole("menuitem", { name: "Add from local folder…", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Edit path", exact: true }).click();
  const input = page.getByTestId("folder-path");
  const register = page.getByTestId("folder-open");
  await expect(register).toBeDisabled();
  await input.fill(pluginFixture.directory + "-missing");
  await expect(register).toBeDisabled();
  await input.press("Enter");
  await expect(page.getByTestId("folder-picker-meta")).toHaveText("folder does not exist");
  const picker = page.getByRole("dialog").filter({ has: register });
  await picker.getByRole("button", { name: "Edit path", exact: true }).click();
  await input.fill(pluginFixture.folder);
  const { promise: registrationAllowed, resolve: allowRegistration } = Promise.withResolvers();
  const delayRegistration = async route => {
    if (route.request().method() === "POST" && route.request().postDataJSON()?.action === "register") await registrationAllowed;
    await route.fallback();
  };
  await page.route("**/api/plugins", delayRegistration);
  try {
    const rejected = page.waitForResponse(response => response.url().endsWith("/api/plugins") && response.request().method() === "POST");
    try {
      await register.click();
      await expect(register).toHaveText("Adding…");
      await expect(register).toBeDisabled();
    } finally {
      allowRegistration();
    }
    expect((await rejected).status()).toBe(400);
  } finally {
    await page.unroute("**/api/plugins", delayRegistration);
  }
  await expect(register).toHaveAccessibleDescription("This folder does not contain a plugin manifest (litzio-plugin.json). Choose a plugin folder.");
  await expect(input).toHaveValue(pluginFixture.folder);
  await expect(register).toBeEnabled();
  if (screenshots) {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const theme of ["light", "dark"]) {
      await page.evaluate(async theme => { const { applyTheme } = await import("/src/theme.ts"); await applyTheme(theme, false); }, theme);
      await picker.screenshot({ path: `docs/design/assets/plugin-register-precheck-1913/after-1440-${theme}.png`, mask: [input, picker.locator(".folder-picker-place")], maskColor: "#777" });
    }
    await page.evaluate(async () => { const { applyTheme } = await import("/src/theme.ts"); await applyTheme("light", false); });
  }
  await input.fill(pluginFixture.directory);
  await register.click();
  await expect(input).not.toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  const installed = page.getByRole("tab", { name: "Installed plugins", exact: true });
  await installed.click();
  const external = page.getByRole("region", { name: "Vite fixture", exact: true });
  await expect(external.getByText(/^Version 0\.1\.0/)).toBeVisible();
  const toggle = external.getByRole("switch", { name: "Enable Vite fixture", exact: true });
  await expect(toggle).toBeEnabled();
  await external.getByRole("switch").click();
  await page.getByRole("dialog").getByRole("button", { name: "Trust and enable", exact: true }).click();
  await expect(toggle).toBeEnabled();
  await expect(external.getByRole("switch")).toBeChecked();
  await expect(external.getByText(/^Version 0\.1\.0 · Local folder/)).toBeVisible();
  const openGitHub = async () => {
    await page.getByRole("tab", { name: "Other sources", exact: true }).click();
    await page.getByRole("button", { name: "More ways to add", exact: true }).click();
    await page.getByRole("menuitem", { name: "Add from GitHub…", exact: true }).click();
  };
  await openGitHub();
  const github = page.getByRole("dialog", { name: "Add plugin from GitHub", exact: true });
  const captureRateLimit = async label => {
    await page.screenshot({
      path: `tmp/github-rate-limit-1773/${label}-1440.png`,
      mask: [page.locator(".activity-bar-status, .document-path, .sidebar-folder-name, .document-start-folder-path")],
    });
  };
  if (screenshots) {
    // Reproduce the previous Host message in the same dialog for visual comparison.
    const legacy = "GitHub 요청 한도에 도달했습니다. 잠시 뒤 다시 시도하세요.";
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.evaluate(async () => { const { i18n } = await import("/src/i18n.ts"); await i18n.changeLanguage("ko"); });
    await page.route("**/api/plugins", route => route.fulfill({ status: 400, json: { error: legacy } }), { times: 1 });
    await page.getByRole("dialog").getByRole("textbox").fill("https://github.com/litzio-fixtures/rate-limited");
    await page.getByRole("textbox", { name: "GitHub 주소" }).press("Enter");
    await expect(page.getByRole("alert")).toHaveText(legacy);
    await captureRateLimit("before-light");
    await page.evaluate(async () => { const { i18n } = await import("/src/i18n.ts"); await i18n.changeLanguage("en"); });
  }
  await github.getByRole("textbox", { name: "GitHub address", exact: true }).fill("https://github.com/litzio-fixtures/rate-limited");
  await github.getByRole("button", { name: "Find", exact: true }).click();
  const rateError = page.getByRole("alert").filter({ hasText: "GitHub rate limit reached." });
  const loginHint = "Sign in with GitHub CLI or set GH_TOKEN to raise the limit.";
  await expect(rateError).toContainText("GitHub rate limit reached. Try again after");
  await expect(github.getByText(loginHint, { exact: true })).toHaveCount(0);
  await page.keyboard.press("Tab");
  const rateDetails = rateError.getByRole("button", { name: "Plugin status details" });
  await expect(rateDetails).toBeFocused();
  await expect(rateDetails).toHaveAccessibleDescription(loginHint);
  await expect(page.getByText(loginHint, { exact: true })).toBeVisible();
  if (screenshots) {
    await page.evaluate(async () => { const { i18n } = await import("/src/i18n.ts"); await i18n.changeLanguage("ko"); });
    await page.setViewportSize({ width: 1440, height: 1100 });
    for (const theme of ["light", "dark"]) {
      await page.evaluate(async theme => { const { applyTheme } = await import("/src/theme.ts"); await applyTheme(theme, false); }, theme);
      await expect(page.getByRole("alert").filter({ hasText: "GitHub 요청 한도에 도달했습니다." })).toBeVisible();
      await captureRateLimit(`after-${theme}`);
    }
    await page.evaluate(async () => {
      const { i18n } = await import("/src/i18n.ts");
      const { applyTheme } = await import("/src/theme.ts");
      await applyTheme("light", false);
      await i18n.changeLanguage("en");
    });
  }
  const address = github.getByRole("textbox", { name: "GitHub address", exact: true });
  const repository = "https://github.com/litzio-fixtures/plugins";
  await address.fill(repository + "/tree/main/plugins/beta");
  await github.getByRole("button", { name: "Find", exact: true }).click();
  await expect(github.getByRole("checkbox", { name: /^Beta fixture/ })).toBeChecked();
  await expect(github.getByRole("button", { name: "Release", exact: true })).toBeDisabled();
  // Editing the address discards the previous result, so Add cannot register another address's folder.
  await address.fill(repository);
  await expect(github.getByRole("checkbox")).toHaveCount(0);
  const add = github.getByRole("button", { name: "Add", exact: true });
  await expect(add).toBeDisabled();
  await github.getByRole("button", { name: "Find", exact: true }).click();
  const installedChoice = github.getByRole("checkbox", { name: /^Already installed fixture/ });
  await expect(installedChoice).toBeDisabled();
  await expect(installedChoice).toHaveAccessibleName(/Installed$/);
  await expect(add).toBeDisabled();
  await github.getByRole("checkbox", { name: /^Beta fixture/ }).check();
  await expect(github.getByRole("button", { name: "Branch", exact: true })).toHaveAttribute("aria-pressed", "true");
  await github.getByRole("checkbox", { name: /^Broken fixture/ }).check();
  await github.getByRole("checkbox", { name: /^Alpha fixture/ }).check();
  await github.getByRole("button", { name: "Release", exact: true }).click();
  const switchTheme = async (language, theme) => page.evaluate(async ({language, theme}) => {
    const { i18n } = await import("/src/i18n.ts");
    const { applyTheme } = await import("/src/theme.ts");
    await i18n.changeLanguage(language);
    await applyTheme(theme, false);
  }, {language, theme});
  const captureGitHub = async (label, width = 1440, height = 900, theme = "light") => {
    if (!screenshots) return;
    const viewport = page.viewportSize();
    await page.setViewportSize({ width, height });
    await switchTheme("ko", theme);
    await page.mouse.move(0, 0);
    await page.getByRole("dialog", { name: "GitHub에서 플러그인 추가", exact: true }).screenshot({
      path: `tmp/plugin-github-multi-2190/${label}-${width}-${theme}.png`,
    });
    await page.setViewportSize(viewport);
    await switchTheme("en", "light");
  };
  await captureGitHub("selected");
  await captureGitHub("selected", 1440, 900, "dark");
  await captureGitHub("selected", 640, 900, "dark");
  await captureGitHub("selected", 1920, 1080);
  const releaseApplyStage = async stage => {
    const response = await page.request.post(pluginFixture.githubOrigin + "/fixture-release/" + stage, { headers: { Connection: "close" } });
    expect(response.status()).toBe(204);
  };
  const registrations = [];
  const recordRegistration = request => {
    if (!request.url().startsWith(origin + "/api/plugins") || request.method() !== "POST") return;
    const { action, source, track } = request.postDataJSON();
    if (action === "register") registrations.push([source, track]);
  };
  page.on("request", recordRegistration);
  await add.click();
  try {
    const beta = github.getByRole("region", { name: "Beta fixture", exact: true });
    const download = beta.locator('[aria-current="step"]');
    await expect(download).toContainText("Download");
    expect(registrations).toEqual([[repository + "/tree/main/plugins/beta", "branch"]]);
    await page.keyboard.press("Escape");
    await expect(github).toHaveCount(0);
    await openGitHub();
    await expect(download).toContainText("Download");
    await captureGitHub("progress");
  } finally {
    await releaseApplyStage("register");
  }
  const broken = github.getByRole("region", { name: "Broken fixture", exact: true });
  await expect(broken.getByRole("status").filter({ hasText: /^Failed$/ })).toBeVisible();
  await expect(broken).toContainText("This plugin declares dependencies without package-lock.json.");
  await expect(github.getByRole("region", { name: "Beta fixture" })).toHaveCount(0);
  await expect(github.getByRole("region", { name: "Alpha fixture" })).toHaveCount(0);
  expect(registrations).toEqual([
    [repository + "/tree/main/plugins/beta", "branch"],
    [repository + "/tree/main/plugins/broken", "release"],
    [repository + "/tree/main/plugins/alpha", "release"],
  ]);
  page.off("request", recordRegistration);
  await captureGitHub("failed");
  await github.getByRole("button", { name: "Close", exact: true }).first().click();
  await expect(github).toHaveCount(0);
  await installed.click();
  const alpha = page.getByRole("region", { name: "Alpha fixture", exact: true });
  await expect(alpha.getByText("Version 1.0.0 · GitHub litzio-fixtures/plugins/plugins/alpha · Release", { exact: true })).toBeVisible();
  await expect(alpha.getByRole("switch")).not.toBeChecked();
  const remote = page.getByRole("region", { name: "Beta fixture", exact: true });
  await expect(remote.getByText("Version 0.2.0 · GitHub litzio-fixtures/plugins/plugins/beta · Branch", { exact: true })).toBeVisible();
  await expect(remote.getByRole("switch", { name: "Enable Beta fixture", exact: true })).not.toBeChecked();
  // The list check, the row and the plugin dialog all show the Host's one result.
  const checkAll = page.getByRole("button", { name: "Check for updates", exact: true });
  await checkAll.click();
  await expect(remote.getByRole("status").filter({ hasText: "Update available" })).toBeVisible();
  // One plugin's settings check only that plugin and can apply its update in place.
  await remote.getByRole("button", { name: "Beta fixture settings", exact: true }).click();
  const betaSettings = page.getByRole("dialog", { name: "Beta fixture", exact: true });
  await expect(betaSettings.getByRole("status").filter({ hasText: "Update available" })).toBeVisible();
  await betaSettings.getByRole("button", { name: "Check for updates", exact: true }).click();
  await expect(betaSettings.getByRole("status").filter({ hasText: "Update available" })).toBeVisible();
  const updateRefusal = "Fixture update could not start.";
  const refuseUpdate = route => route.request().method() === "POST" && route.request().postDataJSON()?.action === "update"
    ? route.fulfill({ status: 503, json: { error: updateRefusal } }) : route.fallback();
  await page.route("**/api/plugins", refuseUpdate);
  try {
    const update = betaSettings.getByRole("button", { name: "Update", exact: true });
    await update.click();
    await expect(update).toHaveAccessibleDescription(updateRefusal);
    await expect(betaSettings.getByRole("button", { name: "Check for updates", exact: true })).not.toHaveAccessibleDescription(updateRefusal);
  } finally {
    await page.unroute("**/api/plugins", refuseUpdate);
  }
  if (screenshots) {
    await page.evaluate(async()=>{const {i18n}=await import('/src/i18n.ts');await i18n.changeLanguage('ko');});
    await page.setViewportSize({width:1440,height:1100});
    await page.mouse.move(0,0);
    await betaSettings.screenshot({path:'docs/design/assets/plugin-github-install-1750/plugin-check-1440-light.png'});
    await page.evaluate(async()=>{const {i18n}=await import('/src/i18n.ts');await i18n.changeLanguage('en');});
  }
  const captureApply = async (stage, translated) => {
    if (!screenshots) return;
    const viewport = page.viewportSize();
    await page.mouse.move(0, 0);
    for (const [width, height] of [[1440, 900], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      for (const theme of ["light", "dark"]) {
        await switchTheme("ko", theme);
        if (translated) await expect(remote.locator('[aria-current="step"]:visible')).toContainText(translated);
        await page.screenshot({
          path: `tmp/plugin-apply-2099/${stage}-${width}-${theme}.png`,
          mask: [page.locator(".activity-bar-status, .document-path, .sidebar-folder-name, .document-start-folder-path")],
          maskColor: theme === "dark" ? "#191d24" : "#f5f6f8",
        });
      }
    }
    await page.setViewportSize(viewport);
    await switchTheme("en", "light");
  };
  const stageIn = target => target.locator('[aria-current="step"]');
  if (pluginFixture.githubOrigin) {
    await page.keyboard.press("Escape");
    const normalHeight = (await remote.boundingBox()).height;
    await captureApply("before");
    const settings = remote.getByRole("button", { name: "Beta fixture settings", exact: true });
    await settings.click();
    try {
      await betaSettings.getByRole("button", { name: "Update", exact: true }).click();
      await expect(stageIn(betaSettings)).toContainText("Download");
      await page.keyboard.press("Escape");
      await expect(betaSettings).toHaveCount(0);
      await expect(stageIn(remote)).toContainText("Download");
      await expect(remote.getByText(/kB \/ .*kB/)).toBeVisible();
      expect(Math.abs((await remote.boundingBox()).height - normalHeight)).toBeLessThanOrEqual(2);
      await captureApply("download", "내려받기");
      await settings.click();
      await expect(stageIn(betaSettings)).toContainText("Download");
      await releaseApplyStage("download");
      await expect(stageIn(betaSettings)).toContainText("Install dependencies");
      await page.keyboard.press("Escape");
      await expect(stageIn(remote)).toContainText("Install dependencies");
      await captureApply("dependencies", "의존성 설치");
      await releaseApplyStage("dependencies");
      await expect(stageIn(remote)).toContainText("Install dependencies · Failed");
      await expect(remote.getByText(/Package download failed \(E?404\)/)).toBeVisible();
      await captureApply("failed", "의존성 설치");
      await expect(remote.getByText(/^Version 0\.2\.0/)).toBeVisible();
      await settings.click();
    } finally {
      await Promise.all([releaseApplyStage("download"), releaseApplyStage("dependencies")]);
    }
  }
  await betaSettings.getByRole("button", { name: "Update", exact: true }).click();
  await expect(betaSettings.getByRole("button", { name: "Update", exact: true })).toHaveCount(0);
  await expect(stageIn(betaSettings)).toHaveCount(0);
  await betaSettings.getByRole("button", { name: "Check for updates", exact: true }).click();
  await expect(betaSettings.getByRole("status").filter({ hasText: "Up to date" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(betaSettings).toHaveCount(0);
  await expect(remote.getByText(/^Version 0\.3\.0 · GitHub/)).toBeVisible();
  const listUpToDate = page.getByRole("status").filter({ hasText: /^Up to date$/ });
  await checkAll.click();
  await expect(listUpToDate).toBeVisible();
  await remote.getByRole("button", { name: "Beta fixture settings", exact: true }).click();
  await expect(betaSettings.getByRole("status").filter({ hasText: "Up to date" })).toBeVisible();
  await betaSettings.getByRole("button", { name: "Check for updates", exact: true }).click();
  await expect(betaSettings.getByRole("status").filter({ hasText: "Up to date" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(listUpToDate).toBeVisible();
  await expect(external.getByRole("button", { name: "Vite fixture", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Open view ·/ })).toHaveCount(0);
  await external.getByRole("button", { name: "Vite fixture settings", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const switchRow = dialog.getByRole('switch', {name:'Simulate failure',exact:true}).locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " settings-row ")]');
  await expect(switchRow).toBeVisible();
  expect(await switchRow.evaluate(row => row.querySelector('[role="switch"]').getBoundingClientRect().right === row.getBoundingClientRect().right)).toBe(true);
  await expect(dialog.locator('input[type="password"]')).toHaveAccessibleName('Access token');
  await expect(dialog.locator('input[type="password"]')).toHaveAccessibleDescription('Not configured');
  await expect(dialog.getByRole('status', {name:''}).filter({hasText:/^Not configured$/})).toBeVisible();
  await expect(page.getByText("Simulates service availability", { exact: true })).not.toBeVisible();
  if(screenshots) {
    await page.evaluate(async()=>{const {i18n}=await import('/src/i18n.ts');await i18n.changeLanguage('ko');});
    for(const [width,theme] of [[1440,'light'],[1440,'dark'],[640,'light']]) {
      await page.setViewportSize({width,height:1100});
      await page.evaluate(async theme=>{const {applyTheme}=await import('/src/theme.ts');await applyTheme(theme,false);},theme);
      await dialog.screenshot({path:`docs/design/assets/settings-parts-1685/after-plugin-settings-${width}-${theme}.png`});
    }
    await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0);
    for(const [width,theme] of [[1440,'light'],[1440,'dark'],[640,'light']]) {
      await page.setViewportSize({width,height:1100});
      await page.evaluate(async theme=>{const {applyTheme}=await import('/src/theme.ts');await applyTheme(theme,false);},theme);
      await page.mouse.move(0,0);
      await expect(page.locator('[data-slot=tooltip-content][data-open]')).toHaveCount(0);
      await page.getByTestId('settings-dialog').screenshot({path:`docs/design/assets/settings-parts-1685/plugin-list-${width}-${theme}.png`});
    }
    await page.setViewportSize({width:1440,height:1100});
    await page.evaluate(async()=>{const {applyTheme}=await import('/src/theme.ts');await applyTheme('light',false);});
    await page.mouse.move(0,0);
    await page.getByTestId('settings-dialog').screenshot({path:'docs/design/assets/plugin-github-install-1750/after-1440-light.png'});
    await external.getByRole('button',{name:'Vite fixture 설정',exact:true}).click();
    await page.evaluate(async()=>{const {i18n}=await import('/src/i18n.ts');await i18n.changeLanguage('en');});
    await page.setViewportSize({width:1440,height:1000});
    await page.evaluate(async()=>{const {applyTheme}=await import('/src/theme.ts');await applyTheme('light',false);});
  }
  const serviceUrl = dialog.getByRole("textbox", { name: "Service URL", exact: true });
  const limit = dialog.getByRole("spinbutton", { name: "Limit", exact: true });
  const saves = [];
  let resumeLimit;
  const holdLimit = new Promise(resolve => { resumeLimit = resolve; });
  await page.route("**/api/plugins", async route => {
    const data = route.request().postDataJSON();
    if (data?.action === "settings") {
      saves.push(data.settings);
      if (data.settings.limit === 2) await holdLimit;
    }
    await route.continue();
  });
  await serviceUrl.focus();
  await serviceUrl.press("Tab");
  await limit.press("Tab");
  await limit.fill("1");
  await limit.press("Tab");
  await expect(limit).toHaveAccessibleDescription("Saved");
  await limit.fill("2");
  await limit.press("Tab");
  await expect.poll(() => saves.at(-1)?.limit).toBe(2);
  await limit.focus();
  await limit.press("Tab");
  await limit.fill("1");
  await limit.press("Tab");
  await limit.fill("");
  await limit.press("Tab");
  // Each queued save restarts the plugin. Wait for the last write before checking its feedback.
  const cleared = page.waitForResponse(response => {
    const request = response.request();
    if (!response.url().endsWith("/api/plugins") || request.method() !== "POST") return false;
    const data = request.postDataJSON();
    return data.action === "settings" && !Object.hasOwn(data.settings, "limit");
  });
  resumeLimit();
  expect((await cleared).ok()).toBe(true);
  await expect(limit).toHaveAccessibleDescription("Saved");
  expect(saves).toEqual([{ limit: 1 }, { limit: 2 }, { limit: 1 }, {}]);
  await page.unroute("**/api/plugins");
  await serviceUrl.fill("https://fixture.example.test/service");
  const check = dialog.getByRole("button", { name: "Check connection", exact: true });
  let invokes = 0;
  page.on("request", request => { if (request.url().endsWith("/api/plugins") && request.method() === "POST" && request.postDataJSON()?.action === "invoke") invokes++; });
  await page.route("**/api/plugins", async route => {
    const data = route.request().postDataJSON();
    if (data?.action === "settings") return route.fulfill({ status: 400, json: { error: "Fixture save rejected" } });
    await route.continue();
  });
  await serviceUrl.press("Tab");
  await expect(serviceUrl).toHaveAttribute("aria-invalid", "true");
  await expect(serviceUrl).toHaveValue("https://fixture.example.test/service");
  await expect(serviceUrl).toHaveAccessibleDescription("Save failed: Could not save settings. Check the values and try again.");
  await check.click();
  expect(invokes).toBe(0);
  await page.unroute("**/api/plugins");
  await page.route("**/api/plugins", async route => {
    if (route.request().postDataJSON()?.action === "settings") return route.fulfill({ status: 400, json: { error: "opaque validator message", settingsIssues: [{ keyword: "type", path: "/failure" }] } });
    await route.continue();
  });
  await serviceUrl.focus();
  await serviceUrl.press("Tab");
  await expect(dialog.getByRole("switch", { name: "Simulate failure", exact: true })).toHaveAttribute("aria-invalid", "true");
  await expect(dialog.getByRole("switch", { name: "Simulate failure", exact: true })).toHaveAccessibleDescription("Save failed: Enter a value of the expected type.");
  await page.unroute("**/api/plugins");
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route("**/api/plugins", async route => {
    if (route.request().postDataJSON()?.action === "settings") await gate;
    await route.continue();
  });
  await serviceUrl.focus();
  await check.click();
  await expect(dialog.getByRole("status").filter({ hasText: /^Saving…$/ })).toBeVisible();
  expect(invokes).toBe(0);
  const resumeRestart = pluginFixture.holdSettingsRestart();
  try {
    const restarting = page.waitForResponse(async response => {
      if (!response.url().endsWith("/api/plugins") || response.request().method() !== "GET" || !response.ok()) return false;
      const { plugins } = await response.json();
      return plugins.some(plugin => plugin.id === "fixture.vite" && plugin.settings?.serverUrl === "https://fixture.example.test/service" && !plugin.running);
    });
    release();
    await restarting;
    // Give React a render after the in-flight list response while activation remains paused.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(check).toBeEnabled();
    expect(invokes).toBe(0);
  } finally {
    resumeRestart();
  }
  await expect(serviceUrl).toHaveAccessibleDescription("Saved");
  await expect(dialog.getByRole("status").filter({ hasText: /^Fixture connected$/ })).toBeVisible();
  await page.unroute("**/api/plugins");
  await serviceUrl.fill("");
  await serviceUrl.press("Tab");
  await expect(serviceUrl).toHaveAttribute("aria-invalid", "true");
  await expect(serviceUrl).toHaveValue("");
  // The Service URL input describes the attached error.
  await expect(serviceUrl).toHaveAccessibleDescription("Save failed: This value is too short. Enter a longer value.");
  if (screenshots) await page.screenshot({ path: "tmp/plugin-settings-1407/error-1440.png", mask: [page.locator(".activity-bar-status")] });
  await serviceUrl.fill("https://fixture.example.test/service");
  await serviceUrl.press("Tab");
  await expect(serviceUrl).toHaveAccessibleDescription("Saved");
  await dialog.getByText("Simulate failure", { exact: true }).hover();
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText("Simulates service availability");
  const externalSave = await page.request.post(await page.evaluate(() => location.origin + "/api/plugins"), { headers: { Connection: "close", Origin: await page.evaluate(() => location.origin) }, data: { action: "settings", id: "fixture.vite", settings: { serverUrl: "https://fixture.example.test/updated" } } });
  expect(externalSave.ok()).toBe(true);
  await check.click();
  await expect(serviceUrl).toHaveValue("https://fixture.example.test/updated");
  await serviceUrl.fill("https://fixture.example.test/service");
  await serviceUrl.press("Tab");
  await expect(serviceUrl).toHaveAccessibleDescription("Saved");
  await dialog.getByRole("switch", { name: "Simulate failure", exact: true }).click();
  await expect(check).toBeEnabled();
  await check.click();
  await expect(dialog.getByRole("status").filter({ hasText: /^연결하지 못했습니다\./ })).toBeVisible();
  // Settings saved elsewhere end a running check: its request is aborted and leaves no result.
  let releaseCheck;
  const heldCheck = new Promise(resolve => { releaseCheck = resolve; });
  const isCheck = request => request.url().endsWith("/api/plugins") && request.method() === "POST" && request.postDataJSON()?.action === "invoke";
  await page.route("**/api/plugins", async route => {
    if (isCheck(route.request())) { await heldCheck; return route.abort().catch(() => undefined); }
    await route.continue();
  });
  try {
    const aborted = page.waitForEvent("requestfailed", isCheck);
    await check.click();
    await expect(dialog.getByRole("button", { name: "Checking…", exact: true })).toBeDisabled();
    const changedElsewhere = await page.request.post(await page.evaluate(() => location.origin + "/api/plugins"), { headers: { Connection: "close", Origin: await page.evaluate(() => location.origin) }, data: { action: "settings", id: "fixture.vite", settings: { serverUrl: "https://fixture.example.test/updated" } } });
    expect(changedElsewhere.ok()).toBe(true);
    await aborted;
    await expect(check).toBeEnabled();
    await expect(dialog.getByRole("region", { name: "Check connection", exact: true }).getByRole("status")).toHaveCount(0);
  } finally {
    releaseCheck();
    await page.unrouteAll({ behavior: "wait" });
  }
  await page.keyboard.press("Escape");
  await toggle.click();
  await external.getByRole("button", { name: "Vite fixture settings", exact: true }).click();
  await expect(check).toBeDisabled();
  await check.locator("..").hover();
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText("Plugin disabled");
  await page.keyboard.press("Escape");
  await toggle.click();
  await expect(external.getByRole("switch")).toBeChecked();
  await expect(external.getByRole("status")).toHaveText("Running");
  const listing = await (await page.request.get(await page.evaluate(() => location.origin + "/api/plugins"), { headers: { Connection: "close" } })).json();
  expect(listing.plugins.find(p => p.id === "fixture.vite").status.message).toBe(pluginFixture.sdkVersion);
  if (screenshots) {
    for (const width of [1440, 640]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(width => { localStorage.setItem("litzio.uiLanguage", width === 640 ? "ko" : "en"); localStorage.setItem("litzio.theme", width === 640 ? "dark" : "light"); }, width);
      await page.reload();
      await page.getByRole("button", { name: width === 640 ? "설정" : "Settings", exact: true }).click();
      await page.getByRole("button", { name: width === 640 ? "플러그인" : "Plugins", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Vite fixture", exact: true })).toBeVisible();
      await page.screenshot({ path: `tmp/plugin-settings-1334/after-${width}.png`, mask: [page.locator(".activity-bar-status")] });
      await page.getByRole("button", { name: width === 640 ? "Vite fixture 설정" : "Vite fixture settings", exact: true }).click();
      await page.getByRole("button", { name: width === 640 ? "연결 확인" : "Check connection", exact: true }).click();
      await expect(page.getByRole("dialog").getByText("연결하지 못했습니다. 저장된 서버 주소와 자격 증명을 확인한 뒤 다시 시도하세요.", { exact: true })).toBeVisible();
      expect(await page.getByRole("dialog").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await expect(page.getByRole("dialog").getByRole("textbox", { name: "Service URL", exact: true })).toHaveValue("https://fixture.example.test/service");
      await expect(page.getByRole("dialog").locator('input[type="password"]')).toBeVisible();
      await page.screenshot({ path: `tmp/plugin-settings-1334/detail-${width}.png`, mask: [page.locator(".activity-bar-status")] });
      if (width === 640) {
        const url = page.getByRole("dialog").getByRole("textbox", { name: "Service URL", exact: true });
        await url.fill(""); await url.press("Tab");
        await expect(page.getByText("저장 실패: 입력한 값이 너무 짧습니다. 더 길게 입력하세요.", { exact: true })).toBeVisible();
        await page.screenshot({ path: "tmp/plugin-settings-1407/error-640-ko.png", mask: [page.locator(".activity-bar-status")] });
      }
      await page.keyboard.press("Escape");
    }
    await page.evaluate(() => { localStorage.setItem("litzio.uiLanguage", "en"); localStorage.setItem("litzio.theme", "light"); });
    await page.reload();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Plugins", exact: true }).click();
  }
  if (screenshots) {
    for (const width of [1440, 640]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => { localStorage.setItem("litzio.uiLanguage", "ko"); localStorage.setItem("litzio.theme", "dark"); });
      await page.reload();
      await page.getByRole("button", { name: "설정", exact: true }).click();
      await page.getByRole("button", { name: "플러그인", exact: true }).click();
      await page.getByRole("button", { name: "Vite fixture 설정", exact: true }).click();
      await page.screenshot({ path: `tmp/remove-plugin-1413/settings-${width}.png`, mask: [page.locator(".activity-bar-status")] });
      await page.getByRole("dialog").getByRole("button", { name: "제거", exact: true }).click();
      await page.screenshot({ path: `tmp/remove-plugin-1413/confirm-${width}.png`, mask: [page.locator(".activity-bar-status")] });
      await page.getByRole("button", { name: "취소", exact: true }).click();
      await page.keyboard.press("Escape");
    }
    await page.evaluate(() => { localStorage.setItem("litzio.uiLanguage", "en"); });
    await page.reload();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Plugins", exact: true }).click();
  }
  await external.getByRole("button", { name: "Vite fixture settings", exact: true }).click();
  await dialog.getByRole("button", { name: "Remove", exact: true }).click();
  const confirmation = page.getByRole("dialog", { name: "Remove Vite fixture?", exact: true });
  await expect(confirmation.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(toggle).toBeChecked();
  await external.getByRole("button", { name: "Vite fixture settings", exact: true }).click();
  await dialog.getByRole("button", { name: "Remove", exact: true }).click();
  await confirmation.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(external).toHaveCount(0);
  await expect(installed).toBeFocused();
  // The Host outlives this scenario, so leave it without the plugins installed from GitHub.
  for (const id of ["fixture.beta", "fixture.alpha"]) await managePlugin({ action: "unregister", id });
}
