async (page, { clickAndWaitForPageClose, expect, openPath, openFolderPicker, pluginFixture, screenshots }) => {
  const origin = page.url().split("/").slice(0, 3).join("/");
  const health = await page.request.get(origin + "/daemon/health", {
    headers: { Connection: "close", "X-Litzio-Protocol": "4" },
  });
  expect(health.ok()).toBe(true);
  const { instanceId, productVersion, screenInstanceGuard } = await health.json();
  const version = { instanceId, productVersion, screenInstanceGuard };
  const installBridge = ({ instanceId, productVersion, screenInstanceGuard }) => {
    const legacy = sessionStorage.getItem("fixture-legacy-daemon") === "true";
    window.litzioDesktop = {
      hostConnection: async () => ({
        url: location.origin, instanceId: legacy ? "legacy-instance" : instanceId, productVersion,
        screenInstanceGuard: legacy ? undefined : screenInstanceGuard, desktopVersion: productVersion,
      }),
      info: async () => ({ version: productVersion, channel: "stable", updatesSupported: false, update: { phase: "idle" } }),
      startup: async () => ({}),
      onReopen: listener => { window.reopen = listener; },
      reportLateHealth: async () => { window.healthDelayed = true; },
      checkDaemon: async () => window.offline ? { problem: "Temporary failure", ended: false } : undefined,
      reconnectDaemon: () => new Promise((resolve, reject) => {
        window.resume = fail => {
          window.resume = undefined;
          if (fail) return reject(new Error("Temporary failure"));
          window.offline = false;
          resolve(window.litzioDesktop.hostConnection());
        };
      }),
      setTheme: async () => false, setWindowBackground: async () => {},
      onUpdateState: () => () => {}, onRestartCheck: () => () => {}, reportPendingWork: () => {},
    };
  };
  await page.addInitScript(installBridge, version);
  const code = legacy => `export default function(React) {
    return function Screen({ ui, saveDocument, setCurrentFile, pickPath }) {
      const [status, setStatus] = React.useState("Ready");
      async function save(name) {
        setStatus("Saving sample");
        try {
          const result = await saveDocument({ name, authoring: { title: "Slow save sample", inputs: [] } });
          setStatus(result.revision ? "Sample saved" : "Missing revision");
        } catch (error) { setStatus(error.name); }
      }
      return React.createElement(ui.ScreenLayout, { status: React.createElement(ui.Status, { tone: "neutral", label: status }),
        actions: React.createElement(React.Fragment, null,
          React.createElement("input", { "aria-label": "Memo" }),
          React.createElement(ui.Button, { onClick: () => {
            const pick = () => pickPath({kind:"folder"}).then(() => "resolved", error => error.name);
            window.firstPick = pick();
            window.duplicatePick = pick();
          } }, "Pick twice"),
          React.createElement(ui.Button, { onClick: () => save(${JSON.stringify(legacy ? "legacy-save.md" : "slow-save.md")}) }, "Save sample"),
          ${legacy ? 'React.createElement(ui.Button, { onClick: () => save("replacement-save.md") }, "Save after replacement")' : "null"},
          ${["README", "measurements.CSV"].map(name => `React.createElement(ui.Button, { onClick: () => setCurrentFile(${JSON.stringify(pluginFixture.folder + "/" + name)}) }, ${JSON.stringify("Work on " + name)})`).join(", ")}) });
    };
  }`;
  let legacy = false;
  const catalog = route => route.fulfill({ json: {
    screens: [{ plugin: "fixture.slow", id: "main", entry: "screen.jsx", title: "Slow save", primary: true, code: code(legacy), codeRevision: "1",
      fileActions: [{ id: "open-sample", label: "Open measurement screen", extensions: [".csv"], screenId: "main", icon: "FileText", openByDefault: false }] }],
    receipt: { outcome: "success" },
  } });
  await page.route("**/api/plugin-screens", catalog);
  // Fail code reads while the window keeps receiving the same valid screen list.
  const brokenCode = route => route.request().postDataJSON().screenCode === false
    ? route.fallback() : route.fulfill({ contentType: "application/json", body: "{" });
  await page.route("**/api/plugin-screens", brokenCode);
  // A recent folder that is not a favorite, for the detached window's picker below.
  const recentFolder = pluginFixture.folder + (pluginFixture.folder.includes("\\") ? "\\" : "/") + "output";
  await page.evaluate(folder => localStorage.setItem("litzio.recentFolders.v2", JSON.stringify([folder])), recentFolder);
  await page.reload();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openPath(page, pluginFixture.document);
  await page.getByTestId("activity-bar").getByRole("button", { name: "Slow save", exact: true }).click();
  const workspace = page.getByTestId("view-workspace").filter({ visible: true });
  await expect(workspace.getByText("Unavailable", { exact: true })).toBeVisible();
  await page.unroute("**/api/plugin-screens", brokenCode);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(workspace.getByRole("button", { name: "Save sample" })).toBeVisible();
  const hostStatus = page.locator(".activity-bar-status");
  const firstTimeout = async () => {
    await page.waitForFunction(() => window.healthDelayed, undefined, { timeout: 12_000 });
    await expect(hostStatus).toHaveAttribute("data-tone", "ok");
  };
  await expect(hostStatus).toHaveAttribute("data-tone", "ok");

  // #2236: Desktop binds the screen tab to the daemon instance, while Explorer's rename and delete
  // finish on the plain Host client. The screen's assistant file must still follow them.
  const sent = [];
  const settings = { provider: "codex", permissionMode: "opened-folders", model: "gpt-6-luna", reasoningEffort: "low", responseLanguage: "en" };
  const conversation = { id: "desktop-screen-file", title: "Screen file", folders: [pluginFixture.folder], createdAt: Date.now(), updatedAt: Date.now(), ...settings, turns: [] };
  const row = name => page.getByRole("treeitem", { name, exact: true });
  await openFolderPicker(page);
  await page.getByTestId("folder-path").fill(pluginFixture.folder);
  await page.getByTestId("folder-open").click();
  await row("README").waitFor();
  const trashed = await row("measurements.CSV").getAttribute("data-path");
  const assistantRoutes = {
    "**/api/assistant/settings*": route => route.fulfill({ json: settings }),
    "**/api/assistant/models*": route => route.fulfill({ json: { provider: "codex", models: [{ id: "luna", model: settings.model, displayName: "GPT Luna", defaultReasoningEffort: "low", supportedReasoningEfforts: [{ reasoningEffort: "low" }] }] } }),
    "**/api/assistant/diagnostics*": route => route.fulfill({ json: { provider: "codex", connected: true, account: { type: "chatgpt" } } }),
    "**/api/assistant/conversations*": route => {
      const request = route.request();
      if (request.method() === "POST" && request.postDataJSON().action === "send") {
        const body = request.postDataJSON();
        sent.push(body);
        conversation.turns.push({ id: "turn-" + sent.length, status: "completed", items: [{ id: "user-" + sent.length, kind: "user", text: body.message, submissionId: body.submissionId }] });
        return route.fulfill({ json: { submission: { id: body.submissionId, status: "accepted" }, conversation } });
      }
      return route.fulfill({ json: request.method() === "GET" && !request.url().includes("?id=") ? [conversation] : conversation });
    },
    // OS Trash is the Host's own work and never invoked by tests; answer the synthetic file's delete with the Host's success reply.
    "**/api/file": route => {
      const input = route.request().postDataJSON();
      return route.request().method() === "DELETE" && input?.path === trashed && !input.checkOnly ? route.fulfill({ json: { path: trashed } }) : route.fallback();
    },
  };
  for (const [url, handler] of Object.entries(assistantRoutes)) await page.route(url, handler);
  await page.getByRole("button", { name: /^Assistant(?: — |$)/ }).click();
  const panel = page.getByTestId("assistant-panel");
  const viewed = panel.locator(".assistant-context-file > span").first();
  const sendViewed = async () => {
    const before = sent.length;
    await panel.getByRole("textbox").fill("Summarize this file");
    await panel.getByRole("button", { name: "Send message", exact: true }).click();
    await expect.poll(() => sent.length).toBe(before + 1);
    return sent.at(-1).document;
  };
  const renameFile = async (from, to) => {
    await row(from).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Rename…", exact: true }).click();
    const name = page.getByTestId("sidebar").getByRole("textbox", { name: "File name", exact: true });
    await name.fill(to);
    await name.press("Enter");
    await row(from).waitFor({ state: "detached" });
  };
  await workspace.getByRole("button", { name: "Work on README", exact: true }).click();
  await expect(viewed).toHaveText("README");
  await renameFile("README", "README-2236");
  await expect(viewed).toHaveText("README-2236");
  expect(await sendViewed()).toEqual({ path: await row("README-2236").getAttribute("data-path") });
  await renameFile("README-2236", "README");
  await expect(viewed).toHaveText("README");
  await workspace.getByRole("button", { name: "Work on measurements.CSV", exact: true }).click();
  await expect(viewed).toHaveText("measurements.CSV");
  await row("measurements.CSV").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open measurement screen", exact: true }).click();
  const fileTab = page.getByRole("tab", { name: "measurements.CSV", exact: true });
  await expect(fileTab).toHaveAttribute("aria-selected", "true");

  // A tray reopen retries discovery without ending either screen while the same daemon is alive.
  const childBridge = await page.context().addInitScript(installBridge, version);
  await page.context().route("**/api/plugin-screens", catalog);
  await fileTab.click({ button: "right" });
  const popup = page.waitForEvent("popup");
  await page.getByRole("menuitem", { name: "Move to new window", exact: true }).click();
  const child = await popup;
  try {
    const memo = target => target.getByRole("textbox", { name: "Memo" });
    await page.getByRole("tab", { name: "Slow save", exact: true }).click();
    await memo(page).fill("main draft");
    await memo(child).fill("detached draft");
    await page.evaluate(() => { window.offline = true; });
    await expect(hostStatus).toHaveAttribute("data-tone", "error", { timeout: 10_000 });
    await page.evaluate(() => window.reopen());
    await page.waitForFunction(() => !!window.resume);
    await page.evaluate(() => window.resume());
    await expect(hostStatus).toHaveAttribute("data-tone", "ok");
    await expect(memo(page)).toHaveValue("main draft");
    await expect(memo(child)).toHaveValue("detached draft");

    // Two failed tray reopens must keep both drafts and the last binding for background recovery.
    await page.evaluate(() => { window.offline = true; });
    const disconnected = page.getByRole("button", { name: "Background service — Unreachable", exact: true });
    await expect(disconnected).toBeVisible({ timeout: 10_000 });
    for (let attempt = 0; attempt < 2; attempt++) {
      await page.evaluate(() => window.reopen());
      await page.waitForFunction(() => !!window.resume);
      await expect(disconnected).toHaveCount(0);
      await page.evaluate(() => window.resume(true));
      await expect(disconnected).toBeVisible();
    }
    await expect(memo(page)).toHaveValue("main draft");
    await expect(memo(child)).toHaveValue("detached draft");
    await page.evaluate(() => { window.offline = false; });
    await expect(hostStatus).toHaveAttribute("data-tone", "ok", { timeout: 10_000 });
    await expect(memo(page)).toHaveValue("main draft");
    await expect(memo(child)).toHaveValue("detached draft");

    // Keep a picker open in the detached window while the main window replaces the client.
    await child.getByRole("button", { name: "Pick twice" }).click();
    const childPicker = child.getByRole("dialog", { name: "Choose folder" });
    await expect(childPicker).toBeVisible();
    // The detached window lists the main window's folders.
    await expect(childPicker.getByRole("region", { name: "Favorites", exact: true }).getByTitle(pluginFixture.folder, { exact: true })).toBeVisible();
    await expect(childPicker.getByRole("region", { name: "Recent folders", exact: true }).getByTitle(recentFolder, { exact: true })).toBeVisible();
    expect(await child.evaluate(() => window.duplicatePick)).toBe("Error");
    // An explicit Reconnect still ends both screens before the new binding arrives.
    await page.evaluate(() => { window.offline = true; });
    await page.getByRole("button", { name: /^Background service/ }).click();
    const card = page.getByRole("dialog", { name: "Background service", exact: true });
    await card.getByRole("button", { name: "Reconnect", exact: true }).click();
    await page.waitForFunction(() => !!window.resume);
    await expect(card.getByRole("button", { name: "Reconnect", exact: true })).toBeDisabled();
    await expect(card.getByRole("status")).toHaveText("Connecting");
    await expect(memo(page)).toHaveCount(0);
    await expect(memo(child)).toHaveCount(0);
    await expect(child.getByRole("dialog", { name: "Choose folder" })).toHaveCount(0);
    expect(await child.evaluate(() => window.firstPick)).toBe("AbortError");
    await page.evaluate(() => window.resume());
    await expect(card.getByRole("button", { name: "Reconnect", exact: true })).toHaveCount(0);
    await expect(card).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(memo(page)).toHaveValue("");
    await expect(memo(child)).toHaveValue("");
    await child.getByRole("tab", { name: "measurements.CSV", exact: true }).click({ button: "right" });
    await clickAndWaitForPageClose(child.getByRole("menuitem", { name: "Return to main window", exact: true }));
  } finally {
    if (!child.isClosed()) await child.close();
    await childBridge.dispose();
    await page.context().unroute("**/api/plugin-screens", catalog);
  }
  await fileTab.click();
  await row("measurements.CSV").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete file…", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Move to Trash", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await expect(fileTab).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Slow save", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(viewed).toHaveText("No file opened");
  expect(await sendViewed()).toBeUndefined();
  await panel.getByRole("button", { name: "Close assistant", exact: true }).click();

  let holdingSave = false;
  let saveInstance;
  let release;
  const replyGate = new Promise(resolve => { release = resolve; });
  const slowHealth = async route => {
    if (holdingSave) await replyGate;
    await route.continue();
  };
  const slowSave = async route => {
    if (route.request().method() !== "PUT") return route.fallback();
    // The route forwards only the disposable fixture's write.
    expect(route.request().postDataJSON().path.replaceAll("\\", "/"))
      .toBe(pluginFixture.folder.replaceAll("\\", "/") + "/slow-save.md");
    saveInstance = route.request().headers()["x-litzio-host-instance"];
    holdingSave = true;
    const response = await route.fetch({ headers: { ...route.request().headers(), Connection: "close", Origin: origin } });
    expect(response.status()).toBe(201);
    await replyGate;
    await route.fulfill({ response });
  };
  let saveFailure;
  page.on("requestfailed", request => {
    if (request.url().endsWith("/api/document") && request.method() === "PUT") saveFailure = request.failure()?.errorText;
  });
  await page.route("**/daemon/health", slowHealth);
  await page.route("**/api/document", slowSave);
  try {
    await workspace.getByRole("button", { name: "Save sample" }).click();
    await firstTimeout();
    await expect(workspace.getByText("Saving sample", { exact: true })).toBeVisible();
    await expect(hostStatus).toHaveAttribute("data-tone", "error", { timeout: 12_000 });
    if (screenshots) {
      for (const theme of ["light", "dark"]) {
        await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
        await page.screenshot({ path: `tmp/1738-slow-save-${theme}.png`, mask: [page.locator(".sidebar")] });
      }
    }
    expect(saveFailure, "the health timeout must not cancel the save").toBeUndefined();
    await expect(workspace.getByText("Saving sample", { exact: true })).toBeVisible();
  } finally {
    holdingSave = false;
    release();
    await page.unroute("**/daemon/health", slowHealth);
    await page.unroute("**/api/document", slowSave);
  }
  await expect(workspace.getByText("Sample saved", { exact: true })).toBeVisible();
  expect(saveInstance).toBe(instanceId);
  await expect(hostStatus).toHaveAttribute("data-tone", "ok", { timeout: 10_000 });

  // The same address can report a new daemon instance between native reconnects.
  // A rename reply held across that change must leave the ended screen's file alone (#2236).
  await workspace.getByRole("button", { name: "Work on README", exact: true }).click();
  await page.getByRole("button", { name: /^Assistant(?: — |$)/ }).click();
  await expect(viewed).toHaveText("README");
  const readme = await row("README").getAttribute("data-path");
  let releaseRename;
  const renameGate = new Promise(resolve => { releaseRename = resolve; });
  const heldRename = async route => {
    if (route.request().method() === "PATCH") await renameGate;
    return route.fallback();
  };
  await page.route("**/api/file", heldRename);
  await row("README").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename…", exact: true }).click();
  const renameName = page.getByTestId("sidebar").getByRole("textbox", { name: "File name", exact: true });
  await renameName.fill("README-2236");
  await renameName.press("Enter");
  await page.route("**/daemon/health", route => route.fulfill({ json: {
    protocolVersion: "4", productVersion, instanceId: "replacement-instance",
  } }), { times: 1 });
  await expect(workspace.getByText("Unavailable", { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(workspace.getByRole("button", { name: "Save sample" })).toHaveCount(0);
  releaseRename();
  await row("README-2236").waitFor();
  await expect(viewed).toHaveText("README");
  expect(await sendViewed()).toEqual({ path: readme });
  await page.unroute("**/api/file", heldRename);
  await renameFile("README-2236", "README");
  await panel.getByRole("button", { name: "Close assistant", exact: true }).click();
  for (const [url, handler] of Object.entries(assistantRoutes)) await page.unroute(url, handler);

  // Report a legacy daemon at this origin, then hold observations until the real
  // replacement Host would have received any write from the old screen.
  legacy = true;
  let holdHealth = false;
  let releaseHealth;
  const legacyHealthGate = new Promise(resolve => { releaseHealth = resolve; });
  const legacyHealth = async route => {
    if (!holdHealth) return route.fulfill({ json: { protocolVersion: "4", productVersion, instanceId: "legacy-instance" } });
    await legacyHealthGate;
    await route.continue();
  };
  await page.route("**/daemon/health", legacyHealth);
  await page.evaluate(() => sessionStorage.setItem("fixture-legacy-daemon", "true"));
  try {
    await page.reload();
    await page.getByTestId("activity-bar").getByRole("button", { name: "Slow save", exact: true }).click();
    await workspace.getByRole("button", { name: "Save sample" }).click();
    await expect(workspace.getByText("Sample saved", { exact: true })).toBeVisible();
    const oldSave = workspace.getByRole("button", { name: "Save after replacement" });
    await expect(oldSave).toBeVisible();

    holdHealth = true;
    await firstTimeout();
    await expect(workspace.getByText("Unavailable", { exact: true })).toBeVisible();
    await expect(oldSave).toHaveCount(0);
    await expect(hostStatus).toHaveAttribute("data-tone", "error", { timeout: 12_000 });
    // Confirm the new instance at the same address independently of the editor.
    const replacement = await page.request.get(origin + "/daemon/health", {
      headers: { Connection: "close", "X-Litzio-Protocol": "4" },
    });
    expect(replacement.ok()).toBe(true);
    expect((await replacement.json()).instanceId).toBe(instanceId);
    let replacementWrite = false;
    page.on("request", request => {
      if (request.url() === origin + "/api/document" && request.method() === "PUT") replacementWrite = true;
    });
    if (await oldSave.isVisible()) {
      const written = page.waitForResponse(response => response.url() === origin + "/api/document" && response.request().method() === "PUT");
      await oldSave.click();
      await (await written).finished();
      await expect(workspace.getByText("Sample saved", { exact: true })).toBeVisible();
    }
    const saved = await page.request.get(origin + "/api/document?path=" +
      encodeURIComponent(pluginFixture.folder + "/replacement-save.md"), { headers: { Connection: "close" } });
    expect(saved.ok(), "a legacy screen must not create a document on the replacement Host").toBe(false);
    await expect(workspace.getByText("Unavailable", { exact: true })).toBeVisible();
    await expect(oldSave).toHaveCount(0);
    expect(replacementWrite).toBe(false);
  } finally {
    releaseHealth();
    await page.unroute("**/daemon/health", legacyHealth);
  }
}
