async (page, { modelMenu, expect, pluginFixture, screenshots, openFolderPicker, brand }) => {
  const closeManager = async () => {
    await page.getByRole("button", { name: "Expand Explorer", exact: true }).click();
    await expect(page.locator("#panel-plugins")).toHaveCount(0);
  };
  // The window starts observing its screens every 2 s when it loads. An interval registered
  // before the clock keeps running on real time, so the paused read counts below would race it.
  await page.clock.install();
  await page.reload();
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

  await closeManager();

  // This scenario uses a real Host; preceding scenarios can remember mocked threads.
  const forgetConversation = () => page.evaluate(key => localStorage.removeItem(key), brand.storagePrefix + ".assistantConversation.v2");
  await forgetConversation();
  await page.keyboard.press("Control+Shift+Y");
  const assistant = page.getByTestId("assistant-panel");
  const message = assistant.getByRole("textbox", { name: "Message assistant" });
  const stop = assistant.getByRole("button", { name: "Stop response", exact: true });
  await modelMenu(assistant).choose("AI provider", "Codex");
  await message.fill("Install fixture from: " + pluginFixture.directory);
  await assistant.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(stop).toBeVisible();
  await expect.poll(async () => (await (await page.request.get(origin + "/api/plugins", { headers })).json()).plugins.some(plugin => plugin.id === "fixture.vite" && plugin.enabled)).toBe(true);
  await expect(installedScreen).toBeVisible();
  await activityBar.getByRole("button", { name: "Plugins", exact: true }).click();
  await expect(installedPlugin).toBeVisible();
  await closeManager();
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
  const circuitDialog = page.getByRole("dialog", { name: "New circuit", exact: true });
  const circuitName = circuitDialog.getByRole("textbox", { name: "New file name" });
  const destination = circuitDialog.getByTestId("new-file-directory");
  const separator = pluginFixture.folder.includes("\\") ? "\\" : "/";
  const circuitFolder = pluginFixture.folder + separator + "circuits";
  const picked = workspace.locator("output");
  await expect(sidebar.getByTestId("folder")).toHaveCount(0);
  await startCircuit.focus();
  await page.keyboard.press("Enter");
  await expect(circuitName).toBeFocused();
  await expect(destination).toHaveAttribute("title", "");
  await expect(circuitDialog.getByRole("button", { name: "Create" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(picked).toHaveText("null");
  await expect(startCircuit).toBeFocused();
  const retryCircuit = workspace.getByRole("button", { name: "Choose circuit twice" });
  await retryCircuit.click();
  await circuitDialog.getByRole("button", { name: "Edit path", exact: true }).click();
  await circuitDialog.getByTestId("folder-path").fill(circuitFolder + separator);
  await circuitDialog.getByTestId("folder-path").press("Enter");
  await expect(circuitDialog.getByRole("listbox")).toBeFocused();
  await expect(circuitName).toHaveValue("circuit");
  await expect(destination).toHaveAttribute("title", circuitFolder);
  await circuitName.fill("retry-circuit");
  await circuitName.press("Enter");
  await expect(circuitName).toHaveValue("retry-circuit.litzsim");
  await expect(destination).toHaveAttribute("title", circuitFolder);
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
  await expect(destination).toHaveAttribute("title", circuitFolder);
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
  await expect(destination).toHaveAttribute("title", examples);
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
  await page.getByRole("button", { name: "Plugins", exact: true }).click();
  await page.locator("#sidebar-plugins").getByRole("button", { name: "More", exact: true }).click();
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
  const isRegistration = request => request.method() === "POST" && request.postDataJSON()?.action === "register";
  const delayRegistration = async route => {
    if (isRegistration(route.request())) await registrationAllowed;
    await route.fallback();
  };
  await page.route("**/api/plugins", delayRegistration);
  try {
    const rejected = page.waitForResponse(response => response.url() === origin + "/api/plugins" && isRegistration(response.request()));
    try {
      await expectSteadyLayout(picker.locator(".folder-picker-footer"), () => register.click());
      await expect(register).toHaveText("Adding…", { useInnerText: true });
      await expect(register).toHaveAccessibleName("Adding…");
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
  const vite = page.getByRole("article", { name: "Vite fixture", exact: true });
  await installedPlugin.getByRole("button").click();
  const external = page.getByRole("region", { name: "Vite fixture", exact: true });
  await expect(vite.getByText(/^Version 0\.1\.0/)).toBeVisible();
  const toggle = vite.getByRole("switch", { name: "Enable Vite fixture", exact: true });
  await expect(toggle).toBeEnabled();
  await toggle.click();
  await page.getByRole("dialog").getByRole("button", { name: "Trust and enable", exact: true }).click();
  await expect(toggle).toBeEnabled();
  await expect(toggle).toBeChecked();
  await expect(vite.getByText(/^Version 0\.1\.0 · Local folder/)).toBeVisible();
  await external.getByRole("button", { name: "Vite fixture", exact: true }).click();
  await expect(page.getByRole("article", { name: "Vite fixture" }).getByText("Updates come from the original folder. To follow GitHub, add the plugin from GitHub.")).toBeVisible();
  const openGitHub = async () => {
    await page.locator("#sidebar-plugins").getByRole("button", { name: "More", exact: true }).click();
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
  const alpha = page.getByRole("region", { name: "Alpha fixture", exact: true });
  await alpha.getByRole("button").click();
  const alphaDetail = page.getByRole("article", { name: "Alpha fixture", exact: true });
  await expect(alphaDetail.getByText("Version 1.0.0 · GitHub litzio-fixtures/plugins/plugins/alpha · Release", { exact: true })).toBeVisible();
  await expect(alphaDetail.getByRole("switch")).not.toBeChecked();
  const remote = page.getByRole("region", { name: "Beta fixture", exact: true });
  const betaSettings = page.getByRole("article", { name: "Beta fixture", exact: true });
  const checkBeta = async () => {
    await betaSettings.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "Check this plugin for updates" }).click();
  };
  await remote.getByRole("button").click();
  await expect(betaSettings.getByText("Version 0.2.0 · GitHub litzio-fixtures/plugins/plugins/beta · Branch", { exact: true })).toBeVisible();
  await expect(betaSettings.getByRole("switch", { name: "Enable Beta fixture", exact: true })).not.toBeChecked();
  // The list check, the row and the plugin dialog all show the Host's one result.
  const checkAll = page.locator(".plugin-list").getByRole("button", { name: "Check for updates", exact: true });
  await checkAll.click();
  await expect(remote.getByRole("status").filter({ hasText: "New version" })).toBeVisible();
  // One plugin's settings check only that plugin and can apply its update in place.
  await remote.getByRole("button", { name: "Beta fixture", exact: true }).click();
  await expect(betaSettings.getByRole("button", { name: "Update to 0.3.0", exact: true })).toBeVisible();
  await checkBeta();
  await expect(betaSettings.getByRole("button", { name: "Update to 0.3.0", exact: true })).toBeVisible();
  const updateRefusal = "Fixture update could not start.";
  const refuseUpdate = route => route.request().method() === "POST" && route.request().postDataJSON()?.action === "update"
    ? route.fulfill({ status: 503, json: { error: updateRefusal } }) : route.fallback();
  await page.route("**/api/plugins", refuseUpdate);
  try {
    const update = betaSettings.getByRole("button", { name: "Update to 0.3.0", exact: true });
    await update.click();
    await expect(update).toHaveAccessibleDescription(updateRefusal);
    await expect(betaSettings.getByRole("button", { name: "More", exact: true })).not.toHaveAccessibleDescription(updateRefusal);
  } finally {
    await page.unroute("**/api/plugins", refuseUpdate);
  }
  if (screenshots) {
    await page.evaluate(async()=>{const {i18n}=await import('/src/i18n.ts');await i18n.changeLanguage('ko');});
    await page.setViewportSize({width:1440,height:1100});
    await page.mouse.move(0,0);
    await betaSettings.screenshot({path:'tmp/shots/plugin-check-1440-light.png'});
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
        if (translated) await expect(betaSettings.locator('[aria-current="step"]:visible')).toContainText(translated);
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
  const leaveBeta = () => alpha.getByRole("button", { name: "Alpha fixture", exact: true }).click();
  const stageIn = target => target.locator('[aria-current="step"]');
  if (pluginFixture.githubOrigin) {
    await leaveBeta();
    const normalHeight = (await remote.boundingBox()).height;
    await captureApply("before");
    const settings = remote.getByRole("button", { name: "Beta fixture", exact: true });
    await settings.click();
    try {
      await betaSettings.getByRole("button", { name: "Update to 0.3.0", exact: true }).click();
      await expect(stageIn(betaSettings)).toContainText("Download");
      await leaveBeta();
      await expect(betaSettings).toHaveCount(0);
      await expect(remote.getByText("Updating", { exact: true })).toBeVisible();
      await settings.click();
      await expect(betaSettings.getByText(/kB \/ .*kB/)).toBeVisible();
      expect(Math.abs((await remote.boundingBox()).height - normalHeight)).toBeLessThanOrEqual(2);
      await captureApply("download", "내려받기");
      await settings.click();
      await expect(stageIn(betaSettings)).toContainText("Download");
      await releaseApplyStage("download");
      await expect(stageIn(betaSettings)).toContainText("Install dependencies");
      await leaveBeta();
      await expect(remote.getByText("Updating", { exact: true })).toBeVisible();
      await settings.click();
      await expect(stageIn(betaSettings)).toContainText("Install dependencies");
      await captureApply("dependencies", "의존성 설치");
      await releaseApplyStage("dependencies");
      await expect(stageIn(betaSettings)).toContainText("Install dependencies · Failed");
      await expect(betaSettings.getByText(/Package download failed \(E?404\)/)).toBeVisible();
      await captureApply("failed", "의존성 설치");
      await expect(betaSettings.getByText(/^Version 0\.2\.0/)).toBeVisible();
      await settings.click();
    } finally {
      await Promise.all([releaseApplyStage("download"), releaseApplyStage("dependencies")]);
    }
  }
  await betaSettings.getByRole("button", { name: "Update to 0.3.0", exact: true }).click();
  await expect(betaSettings.getByRole("button", { name: "Update to 0.3.0", exact: true })).toHaveCount(0);
  await expect(stageIn(betaSettings)).toHaveCount(0);
  await checkBeta();
  await expect(betaSettings.getByRole("status").filter({ hasText: "Up to date" })).toBeVisible();
  await leaveBeta();
  await expect(betaSettings).toHaveCount(0);
  await remote.getByRole("button").click();
  await expect(betaSettings.getByText(/^Version 0\.3\.0 · GitHub/)).toBeVisible();
  const listUpToDate = page.locator(".plugin-list").getByRole("status").filter({ hasText: /^Up to date$/ });
  await checkAll.click();
  await expect(listUpToDate).toBeVisible();
  await remote.getByRole("button", { name: "Beta fixture", exact: true }).click();
  await expect(betaSettings.getByRole("status").filter({ hasText: "Up to date" })).toBeVisible();
  await checkBeta();
  await expect(betaSettings.getByRole("status").filter({ hasText: "Up to date" })).toBeVisible();
  await leaveBeta();
  await expect(listUpToDate).toBeVisible();
  await expect(external.getByRole("button", { name: "Vite fixture", exact: true })).toHaveAttribute("aria-current", "false");
  for (const [language, name] of [["ko", "Vite fixture: 열기"], ["en", "Vite fixture: Open"]]) {
    await page.evaluate(async language => (await import("/src/i18n.ts")).i18n.changeLanguage(language), language);
    await page.keyboard.press("Control+/");
    for (const query of [">Vite fixture", ">fixture.vite"]) {
      await page.getByRole("combobox").fill(query);
      await expect(page.getByRole("option")).toHaveCount(1);
      await expect(page.getByRole("option", { name, exact: true })).toBeVisible();
    }
    await page.keyboard.press("Escape");
    await expect(page.getByRole("option")).toHaveCount(0);
  }
  await external.getByRole("button", { name: "Vite fixture", exact: true }).click();
  const dialog = page.getByRole("article", { name: "Vite fixture", exact: true });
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
      await dialog.screenshot({path:`tmp/shots/after-plugin-settings-${width}-${theme}.png`});
    }
    await page.getByTestId("activity-bar").getByRole("button", { name: "플러그인", exact: true }).click();
    for(const [width,theme] of [[1440,'light'],[1440,'dark'],[640,'light']]) {
      await page.setViewportSize({width,height:1100});
      await page.evaluate(async theme=>{const {applyTheme}=await import('/src/theme.ts');await applyTheme(theme,false);},theme);
      await page.mouse.move(0,0);
      await expect(page.locator('[data-slot=tooltip-content][data-open]')).toHaveCount(0);
      await page.locator("#sidebar-plugins").screenshot({path:`tmp/shots/plugin-list-${width}-${theme}.png`});
    }
    await page.setViewportSize({width:1440,height:1100});
    await page.evaluate(async()=>{const {applyTheme}=await import('/src/theme.ts');await applyTheme('light',false);});
    await page.mouse.move(0,0);
    await page.locator("#panel-plugins").screenshot({path:'tmp/shots/github-install-1440-light.png'});
    await external.getByRole('button',{name:'Vite fixture',exact:true}).click();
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
  await expectSteadyLayout(dialog.locator(".plugin-fields:visible .shared-row"), () => limit.press("Tab"));
  await expect.poll(() => saves.at(-1)?.limit).toBe(2);
  await leaveBeta();
  await external.getByRole("button", { name: "Vite fixture", exact: true }).click();
  await expect(limit).toHaveValue("2");
  await expect(limit).toHaveAccessibleDescription("Saving…");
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
  await expectSteadyLayout(dialog.locator("input:visible, [role=switch]:visible"), () => serviceUrl.press("Tab"));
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
  await expectSteadyLayout(dialog.locator(".plugin-fields:visible .shared-row"), () => serviceUrl.press("Tab"));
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
    await expectSteadyLayout(dialog.locator(".plugin-fields:visible button"), () => check.click());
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
  await leaveBeta();
  await external.getByRole("button").click();
  await toggle.click();
  await external.getByRole("button", { name: "Vite fixture", exact: true }).click();
  await expect(check).toBeDisabled();
  await check.locator("..").hover();
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText("Plugin disabled");
  await leaveBeta();
  await external.getByRole("button").click();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(vite.getByRole("button", { name: "Open", exact: true })).toBeVisible();
  const listing = await (await page.request.get(await page.evaluate(() => location.origin + "/api/plugins"), { headers: { Connection: "close" } })).json();
  expect(listing.plugins.find(p => p.id === "fixture.vite").status.message).toBe(pluginFixture.sdkVersion);
  if (screenshots) {
    for (const width of [1440, 640]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(width => { localStorage.setItem("litzio.uiLanguage", width === 640 ? "ko" : "en"); localStorage.setItem("litzio.theme", width === 640 ? "dark" : "light"); }, width);
      await page.reload();
      await page.getByRole("button", { name: width === 640 ? "플러그인" : "Plugins", exact: true }).click();
      await expect(external.getByRole("button", { name: "Vite fixture", exact: true })).toBeVisible();
      await page.screenshot({ path: `tmp/plugin-settings-1334/after-${width}.png`, mask: [page.locator(".activity-bar-status")] });
      await external.getByRole("button", { name: "Vite fixture", exact: true }).click();
      await page.getByRole("button", { name: width === 640 ? "연결 확인" : "Check connection", exact: true }).click();
      await expect(dialog.getByText("연결하지 못했습니다. 저장된 서버 주소와 자격 증명을 확인한 뒤 다시 시도하세요.", { exact: true })).toBeVisible();
      expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await expect(dialog.getByRole("textbox", { name: "Service URL", exact: true })).toHaveValue("https://fixture.example.test/service");
      await expect(dialog.locator('input[type="password"]')).toBeVisible();
      await page.screenshot({ path: `tmp/plugin-settings-1334/detail-${width}.png`, mask: [page.locator(".activity-bar-status")] });
      if (width === 640) {
        const url = dialog.getByRole("textbox", { name: "Service URL", exact: true });
        await url.fill(""); await url.press("Tab");
        await expect(page.getByText("저장 실패: 입력한 값이 너무 짧습니다. 더 길게 입력하세요.", { exact: true })).toBeVisible();
        await page.screenshot({ path: "tmp/plugin-settings-1407/error-640-ko.png", mask: [page.locator(".activity-bar-status")] });
      }
      await page.keyboard.press("Escape");
    }
    await page.evaluate(() => { localStorage.setItem("litzio.uiLanguage", "en"); localStorage.setItem("litzio.theme", "light"); });
    await page.reload();
    await page.getByRole("button", { name: "Plugins", exact: true }).click();
  }
  if (screenshots) {
    for (const width of [1440, 640]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => { localStorage.setItem("litzio.uiLanguage", "ko"); localStorage.setItem("litzio.theme", "dark"); });
      await page.reload();
      await page.getByRole("button", { name: "플러그인", exact: true }).click();
      await external.getByRole("button", { name: "Vite fixture", exact: true }).click();
      await page.screenshot({ path: `tmp/remove-plugin-1413/settings-${width}.png`, mask: [page.locator(".activity-bar-status")] });
      await page.getByRole("article").getByRole("button", { name: "더 보기", exact: true }).click();
      await page.getByRole("menuitem", { name: "제거…" }).click();
      await page.screenshot({ path: `tmp/remove-plugin-1413/confirm-${width}.png`, mask: [page.locator(".activity-bar-status")] });
      await page.getByRole("button", { name: "취소", exact: true }).click();
      await page.keyboard.press("Escape");
    }
    await page.evaluate(() => { localStorage.setItem("litzio.uiLanguage", "en"); });
    await page.reload();
    await page.getByRole("button", { name: "Plugins", exact: true }).click();
  }
  await external.getByRole("button", { name: "Vite fixture", exact: true }).click();
  await dialog.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Remove…" }).click();
  const confirmation = page.getByRole("dialog", { name: "Remove Vite fixture?", exact: true });
  await expect(confirmation.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "More", exact: true })).toBeFocused();
  await expect(toggle).toBeChecked();
  await external.getByRole("button", { name: "Vite fixture", exact: true }).click();
  await dialog.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Remove…" }).click();
  await confirmation.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(external).toHaveCount(0);
  await expect(page.locator("#panel-plugins")).toHaveCount(0);
  await expect(page.getByText("The selected plugin is no longer available.", { exact: true })).toHaveCount(0);
  // The Host outlives this scenario, so leave it without the plugins installed from GitHub.
  for (const id of ["fixture.beta", "fixture.alpha"]) await managePlugin({ action: "unregister", id });
}
