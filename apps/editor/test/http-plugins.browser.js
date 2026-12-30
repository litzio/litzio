async (page, { expect, pluginFixture, screenshots, openFolderPicker, openDocument, reloadDocument, waitForExplorerLayout }) => {
  const plugins = page.getByTestId("activity-bar").getByRole("button", { name: /^(Plugins|플러그인)$/ });
  const sidebar = page.locator("#sidebar-plugins");
  const closeManager = async () => {
    for (const id of ["plugins", "plugin-sources"]) {
      const tab = page.locator("#tab-" + id);
      if (await tab.count()) await tab.press("Delete");
      await expect(page.locator("#panel-" + id)).toHaveCount(0);
    }
    if (await plugins.getAttribute("aria-expanded") === "true") await plugins.click();
  };
  const secretSaves = [];
  const driveDetail = page.getByRole("article", { name: "Drive fixture", exact: true });
  const pickDrive = async () => {
    await openManager();
    await sidebar.getByRole("button", { name: "Drive fixture", exact: true }).click();
  };
  const secretInput = page.getByLabel("Access token", { exact: true });
  const expectSecretState = async status => {
    await expect(secretInput).toHaveValue("");
    if (status === "Not configured") await expect(driveDetail.getByRole("button", { name: "Delete secret" })).toHaveCount(0);
    await expect(secretInput).toHaveAccessibleDescription(status);
    await expect(page.locator('.plugin-secret-form').filter({ has: secretInput }).getByRole('status')).toHaveText(status);
  };
  // Deleting a stored secret is destructive: Cancel keeps it and returns focus, Delete removes it.
  const deleteSecret = async ({ cancelFirst = false } = {}) => {
    const trigger = page.getByRole("button", { name: "Delete secret", exact: true });
    const before = cancelFirst ? await secretInput.getAttribute("aria-describedby").then(id => page.locator(`[id="${id}"]`).innerText()) : undefined;
    await trigger.click();
    const confirm = page.getByRole("dialog", { name: "Delete Access token?", exact: true });
    await expect(confirm.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    if (cancelFirst) {
      await page.keyboard.press("Escape");
      await expect(confirm).toBeHidden();
      await expect(trigger).toBeFocused();
      await expect(page.locator('.plugin-secret-form').filter({ has: secretInput }).getByRole('status')).toHaveText(before);
      await trigger.click();
    }
    await confirm.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(confirm).toBeHidden();
  };
  const saveSecret = async afterSave => {
    const start = Date.now();
    // The enabled fixture protects once and reads once on restart (60s each), then refreshes.
    const wait = { timeout: 2 * 60_000 + 15_000 };
    const saved = page.waitForResponse(response => response.url().endsWith("/api/plugins/secrets") && response.request().method() === "POST", wait);
    const refreshed = page.waitForResponse(response => response.url().endsWith("/api/plugins") && response.request().method() === "GET", wait);
    await page.getByRole("button", { name: "Save secret", exact: true }).click();
    expect((await saved).ok()).toBe(true);
    const storedMs = Date.now() - start;
    await afterSave?.();
    expect((await refreshed).ok()).toBe(true);
    secretSaves.push({ storedMs, refreshedMs: Date.now() - start });
  };
  const openManager = async () => {
    if (await plugins.getAttribute("aria-expanded") !== "true") await plugins.click();
  };
  const expandExplorer=page.getByRole('button',{name:/^(Expand Explorer|탐색기 펼치기)$/});
  const showExplorer = async () => {
    await waitForExplorerLayout(page);
    if (await expandExplorer.isVisible()) await expandExplorer.click();
  };
  const openScreen = async name => {
    await showExplorer();
    await page.getByTestId('activity-bar').getByRole('button',{name,exact:true}).click();
  };
  const observer = await page.context().newPage();
  // Headless Chromium reports every tab focused; explicitly deliver the window
  // lifecycle event after activating the peer, without injecting application state.
  const returnToObserver = async () => {
    await observer.bringToFront();
    await observer.evaluate(() => window.dispatchEvent(new Event('focus')));
  };
  try {
  await observer.goto(page.url());
  await expect(observer.locator('.sidebar')).toBeVisible();
  await page.bringToFront();
  // Drive the real shared-folder workflow through the Plugins tab, and keep a peer
  // screen open during the update so it must observe the applied bundle.
  const sourceFixture = pluginFixture.catalog;
  const catalogId = "fixture.catalog-screen";
  const cli = (...args) => pluginFixture.cli(["plugins", ...args]);
  const more = sidebar.getByRole("button", { name: /^(More|더 보기)$/ });
  const openSources = async () => {
    await openManager();
    await more.click();
    await page.getByRole("menuitem", { name: /^(Manage sources|배포처 관리)$/ }).click();
  };
  const pickCatalog = async () => {
    await openManager();
    await sidebar.getByRole("button", { name: "Catalog screen fixture", exact: true }).click();
  };
  const panel = page.locator("#panel-plugin-sources");
  const row = (name = "Catalog screen fixture") => panel.getByRole("region", { name, exact: true });
  const progress = row().getByRole("list", { name: "Plugin apply progress" });
  const setCaptureLanguage = async language => {
    await page.evaluate(language => {
      localStorage.setItem("litzio.uiLanguage", language);
      localStorage.setItem("litzio.theme", "light");
    }, language);
    await page.reload();
    await page.getByRole("button", { name: /^(Plugins|플러그인)$/ }).click();
  };
  const captureUnpublish = (state, size) => page.screenshot({ path: `tmp/plugin-unpublish-2245/${state}-${size}.png` });
  const captureSource = async state => {
    if (!screenshots) return;
    await page.mouse.move(0, 0);
    const viewport = page.viewportSize();
    const original = await page.evaluate(() => document.documentElement.dataset.theme);
    const pathLabel = state === "empty-catalog" ? await panel.getByLabel("Source address", { exact: true }).evaluate(select => {
      const option = select.selectedOptions[0];
      const label = option.text;
      option.text = "\\\\server\\share\\plugins";
      return label;
    }) : undefined;
    try {
      // Use the actual renderer theme selectors while keeping the open dialog
      // or Host apply stage intact for all four captures.
      for (const theme of ["light", "dark"]) {
        await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
        for (const [width, height] of [[1920, 1080], [1440, 900]]) {
          await page.setViewportSize({ width, height });
          await page.screenshot({ path: "tmp/plugin-sources-2124/" + state + "-" + width + "-" + theme + ".png" });
        }
      }
    } finally {
      await page.setViewportSize(viewport);
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, original);
      if (pathLabel) await panel.getByLabel("Source address", { exact: true }).evaluate((select, label) => {
        select.selectedOptions[0].text = label;
      }, pathLabel);
    }
  };
  const addSource = async (directory, captureExample = false, pick = false) => {
    await panel.getByRole("button", { name: "Add source…", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Add plugin source", exact: true });
    const input = dialog.getByLabel("Folder path or web address");
    await expect(input).toBeFocused();
    if (captureExample) {
      if (screenshots) await captureSource("add");
      await input.fill("relative-fixture-path");
      await dialog.getByRole("button", { name: "Add", exact: true }).click();
      await expect(input).toHaveAttribute("aria-invalid", "true");
      await expect(input).toHaveAccessibleDescription("Enter an absolute folder path or an HTTP(S) folder URL.");
      await expect(input).toHaveValue("relative-fixture-path");
      await expect(dialog.getByRole("button", { name: "Add", exact: true })).toBeEnabled();
    }
    if (pick) {
      // The Host folder picker fills the address; the user still confirms with Add.
      const choose = dialog.getByRole("button", { name: "Choose…", exact: true });
      await choose.click();
      const picker = page.getByRole("dialog", { name: "Choose folder", exact: true });
      // An empty folder for a new source can be made here. Escape while naming leaves both dialogs open.
      await picker.getByRole("button", { name: "Edit path", exact: true }).click();
      await picker.getByTestId("folder-path").fill(directory);
      await picker.getByTestId("folder-path").press("Enter");
      await picker.getByRole("button", { name: "Up", exact: true }).click();
      const newFolder = picker.getByRole("button", { name: "New folder", exact: true });
      const newFolderName = picker.getByTestId("new-folder-name");
      await newFolder.click();
      await newFolderName.fill("picked-source");
      await newFolderName.press("Escape");
      await expect(newFolderName).toHaveCount(0);
      await newFolder.click();
      await newFolderName.fill("picked-source");
      await newFolderName.press("Enter");
      await expect(picker.getByRole("option", { name: "picked-source", exact: true })).toHaveAttribute("aria-selected", "true");
      await picker.getByTestId("folder-open").click();
      await expect(picker).toBeHidden();
      await expect(input).toHaveValue(/[\\/]picked-source$/);
      await choose.click();
      await picker.getByRole("button", { name: "Edit path", exact: true }).click();
      await picker.getByTestId("folder-path").fill(directory);
      await picker.getByTestId("folder-path").press("Enter");
      await picker.getByTestId("folder-open").click();
      await expect(picker).toBeHidden();
      await expect(dialog).toBeVisible();
      await expect(choose).toBeFocused();
      await expect(input).not.toHaveValue("");
    } else await input.fill(directory);
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(dialog).toBeHidden();
  };
  const menu = name => page.getByRole("menuitem", { name, exact: true });
  const confirmInstall = async (name = "Catalog screen fixture", checkFocus = false) => {
    const trigger = row(name).getByRole("button", { name: "Install " + name, exact: true });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Trust and install " + name + "?", exact: true });
    if (checkFocus) {
      await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
      await trigger.press("Enter");
    }
    await dialog.getByRole("button", { name: "Trust and install", exact: true }).click();
  };
  const firstCatalog = cli("publish", sourceFixture.directory, "--to", sourceFixture.source, "--source-name", "Team plugins");
  if (screenshots) for (const plugin of sourceFixture.other) {
    cli("publish", plugin.directory, "--to", sourceFixture.source, ...(plugin.name === "Layout preview" ? ["--platform", "unsupported-cpu"] : []));
  }
  await openManager();
  await expect(sidebar.getByRole("button", { name: /^Installed/ })).toBeVisible();
  await expect(sidebar.getByRole("button", { name: /^Official source/ })).toBeVisible();
  await more.focus();
  await page.keyboard.press("Enter");
  const manageSources = menu("Manage sources");
  await expect(manageSources).toBeFocused();
  await manageSources.press("Enter");
  await expect(panel.getByText("No plugin sources yet")).toBeVisible();
  await captureSource("empty");
  await addSource(sourceFixture.empty, true);
  await expect(panel.getByText("This source has no plugins")).toBeVisible();
  const emptySourcePath = await panel.getByLabel("Source address", { exact: true }).getAttribute("title");
  const emptySourceId = await panel.getByLabel("Source address", { exact: true }).inputValue();
  const emptyAddress = panel.getByText(emptySourcePath, { exact: true }).filter({ visible: true });
  await expect(emptyAddress).toBeVisible();
  await captureSource("empty-catalog");
  await addSource(sourceFixture.source);
  const listedSources = cli("sources", "list").sources;
  const teamSourcePath = listedSources.find(source => source.name === "Team plugins").path;
  const officialId = listedSources.find(source => source.official).sourceId;
  await expect(panel.getByLabel("Source address", { exact: true })).toHaveJSProperty("title", teamSourcePath);
  await expect(panel.getByText(teamSourcePath, { exact: true })).toBeVisible();
  await expect(emptyAddress).toBeHidden();
  await panel.getByLabel("Source address", { exact: true }).selectOption(emptySourceId);
  await expect(emptyAddress).toBeVisible();
  await panel.getByLabel("Source address", { exact: true }).selectOption({ label: "Team plugins" });
  await expect(panel.getByText(teamSourcePath, { exact: true })).toBeVisible();
  const filter = panel.getByLabel("Filter plugins");
  await filter.fill("No matching fixture");
  await expect(panel.getByText("No plugins match the filter")).toBeVisible();
  await filter.fill("Catalog screen fixture");
  await filter.press("Tab");
  await page.keyboard.press("Tab");
  await expect(row().getByRole("button", { name: "Install Catalog screen fixture" })).toBeFocused();
  await filter.fill("");

  sourceFixture.moveBundle(firstCatalog.entry.file, true);
  try {
    await confirmInstall();
    await expect(row().getByText("The plugin bundle is missing. Ask the source owner to republish it.")).toBeVisible();
    await captureSource("failed");
  } finally { sourceFixture.moveBundle(firstCatalog.entry.file, false); }

  try {
    await confirmInstall(undefined, true);
    await expect(progress.getByText("Restart", { exact: true })).toBeVisible();
    await expect(row().getByRole("button", { name: "Install Catalog screen fixture" })).toBeDisabled();
    await page.getByTestId("activity-bar").getByRole("button", { name: "Workflows" }).click();
    await page.locator("#tab-plugin-sources").click();
    await expect(progress.getByText("Restart", { exact: true })).toBeVisible();
    await closeManager();
    await openManager();
    await openSources();
    await expect(panel.getByLabel("Source address", { exact: true })).toHaveJSProperty("title", teamSourcePath);
    await expect(progress.getByText("Restart", { exact: true })).toBeVisible();
    await expect(row().getByRole("button", { name: "Install Catalog screen fixture" })).toBeDisabled();
    await captureSource("applying");
  } finally { sourceFixture.releaseActivation(); }
  await expect(progress).toBeHidden();
  await expect(panel.getByLabel("Source address", { exact: true })).toHaveJSProperty("title", teamSourcePath);
  await expect(row().getByText("Installed", { exact: true })).toBeVisible();
  if (screenshots) {
    await confirmInstall("Notes export");
    await expect(row("Notes export").getByText("Installed", { exact: true })).toBeVisible();
  }
  await closeManager();
  await openScreen("Catalog screen fixture");
  const catalogWorkspace = page.getByTestId("view-workspace");
  await expect(catalogWorkspace.getByText("Catalog screen first", { exact: true })).toBeVisible();
  sourceFixture.editScreen();
  const secondCatalog = cli("publish", sourceFixture.directory, "--to", sourceFixture.source);
  expect(secondCatalog.entry.version).toBe(firstCatalog.entry.version);
  expect(secondCatalog.entry.sha256).not.toBe(firstCatalog.entry.sha256);
  expect(secondCatalog.sourceName).toBe("Team plugins");

  await openManager();
  await openSources();
  await panel.getByLabel("Source address", { exact: true }).selectOption({ label: "Team plugins" });
  await panel.getByRole("button", { name: "Refresh", exact: true }).click();
  const update = row().getByRole("button", { name: "Update Catalog screen fixture", exact: true });
  await expect(update).toBeVisible();
  await captureSource("list");
  await page.setViewportSize({ width: 640, height: 900 });
  const narrow = await panel.evaluate(element => ({
    scroll: element.scrollWidth, width: element.clientWidth,
  }));
  expect(narrow.scroll).toBeLessThanOrEqual(narrow.width);
  await expect(update).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await update.click();
  await expect(row().getByText("Installed", { exact: true })).toBeVisible();
  await pickCatalog();
  const installedCatalog = page.getByRole("article", { name: "Catalog screen fixture", exact: true });
  await expect(installedCatalog.getByText(/· Team plugins$/)).toBeVisible();
  await captureSource("installed");
  await closeManager();
  await openScreen("Catalog screen fixture");
  await expect(catalogWorkspace.getByText("Catalog screen second", { exact: true })).toBeVisible();
  await expect(catalogWorkspace.getByText("Catalog screen first", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Close Catalog screen fixture", exact: true }).click();
  await openManager();
  await openSources();
  const sourceSelect = panel.getByLabel("Source address", { exact: true });
  await sourceSelect.selectOption({ label: "Team plugins" });
  // The sidebar badge accounts for all installed plugins, including the capture fixture.
  cli("check-updates");
  await expect(sidebar.getByText("Up to date", { exact: true })).toBeVisible();
  const removeButton = panel.getByRole("button", { name: "Remove…", exact: true });
  await removeButton.click();
  const removeSource = page.getByRole("dialog", { name: "Remove plugin source?", exact: true });
  const cancelRemoval = removeSource.getByRole("button", { name: "Cancel", exact: true });
  await expect(cancelRemoval).toBeFocused();
  await cancelRemoval.click();
  await expect(removeSource).toBeHidden();
  await expect(removeButton).toBeFocused();
  await expect(sourceSelect.locator("option:checked")).toHaveText("Team plugins");
  await removeButton.press("Enter");
  await removeSource.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(removeSource).toBeHidden();
  await expect(sourceSelect).toBeFocused();
  await expect(panel.getByText("This source has no plugins")).toBeVisible();
  await expect(row()).toHaveCount(0);
  await removeButton.click();
  await removeSource.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(panel.getByText("No plugin sources yet")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Add source…", exact: true })).toBeFocused();
  await pickCatalog();
  await expect(installedCatalog.getByText("Source removed", { exact: true })).toBeVisible();
  await expect(sidebar.getByText("Up to date", { exact: true })).toHaveCount(0);
  await expect(installedCatalog.getByRole("button", { name: "Open", exact: true })).toBeVisible();
  await captureSource("removed");
  const captureCleanup = async (state, theme, width = 1440) => {
    if (!screenshots) return;
    await page.mouse.move(0, 0);
    await page.setViewportSize({ width, height: width === 1920 ? 1080 : 900 });
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
      // Display synthetic addresses in place of the machine-specific fixture paths.
      document.querySelectorAll(".plugin-source-address").forEach((node, index) => {
        node.textContent = index ? "\\\\team\\shared\\plugins" : "공식 배포처 · https://example.invalid/plugins/";
      });
    }, theme);
    await page.screenshot({ path: "tmp/plugin-cleanup-3007/" + state + "-" + width + "-" + theme + ".png", animations: "disabled" });
  };
  const askRemoval = async () => {
    await installedCatalog.getByRole("button", { name: /^(More|더 보기)$/ }).click();
    await page.getByRole("menuitem", { name: /^(Remove…|제거…)$/ }).click();
    const dialog = page.locator(".plugin-confirm");
    await expect(dialog.getByRole("button", { name: /^(Cancel|취소)$/ })).toBeFocused();
    await expect(dialog).toContainText(/saved values|저장된 값/);
    return dialog;
  };
  const startExample = route => route.fulfill({ json: { start: true, samples: { ko: "D:\\Example\\설계 노트.md" } } });
  const officialExample = route => route.request().postDataJSON()?.action === "source-show" && route.request().postDataJSON().source === officialId
    ? route.fulfill({ json: { plugins: [{ id: "example.checklist", name: "문서 검토", description: "검토 항목과 결정 사항을 모아 봅니다.", compatible: true }], receipt: { outcome: "success" } } })
    : route.fallback();
  if (screenshots) {
    await page.route("**/api/document", startExample);
    await page.route("**/api/plugins", officialExample);
    await page.evaluate(() => localStorage.setItem("litzio.recentFolders.v2", JSON.stringify(["D:\\Example\\검토 자료", "D:\\Example\\주간 회의"])));
    await setCaptureLanguage("ko");
    await pickCatalog();
  }
  const catalogRemoval = await askRemoval();
  await expect(catalogRemoval).not.toContainText(/original plugin folder|원본 폴더/);
  await captureCleanup("catalog", "dark");
  const storagePath = "D:\\Example\\plugin-storage\\" + "a4fc0217".repeat(8) + ".json";
  const dataPath = "D:\\Example\\plugin-data\\" + "a4fc0217".repeat(8);
  const retryDeletion = page.getByRole("button", { name: /^(Retry deletion|다시 지우기)$/ });
  let storageRequest;
  const withRetainedPaths = async route => {
    const body = route.request().postDataJSON();
    if (body?.action === "storage-clear") {
      storageRequest = body;
      return route.fulfill({ json: { code: "storage_io", receipt: { outcome: "failure" } } });
    }
    if (body?.action !== "unregister") return route.fallback();
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), retainedStorageFile: storagePath, retainedDataDirectory: dataPath } });
  };
  await page.route("**/api/plugins", withRetainedPaths);
  await catalogRemoval.getByRole("button", { name: /^(Remove|제거)$/ }).click();
  await expect(page.getByText(storagePath, { exact: true })).toBeVisible();
  await expect(page.getByText(dataPath, { exact: true })).toBeVisible();
  await expect(page.locator("#notification-list").getByText(/Reinstalling this plugin will reuse them|다시 설치하면 이 값을/)).toBeVisible();
  await expect(page.locator(".plugin-cleanup-path").getByRole("button", { name: /^(Copy path|경로 복사)$/ })).toHaveCount(2);
  await expect(retryDeletion).toHaveCount(1);
  await captureCleanup("retained", "dark");
  await retryDeletion.click();
  await expect(page.locator("#notification-list").getByText(/Could not confirm deletion|삭제를 확인하지 못했습니다/)).toBeVisible();
  expect(storageRequest).toEqual({ action: "storage-clear", unregisteredId: catalogId });
  await expect(retryDeletion).toBeVisible();
  await page.unroute("**/api/plugins", withRetainedPaths);
  if (screenshots) cli("unregister", "fixture.catalog-notes");
  cli("install", sourceFixture.directory);
  await page.evaluate(() => window.dispatchEvent(new Event("plugins-changed")));
  await expect(retryDeletion).toHaveCount(0);
  await expect(page.getByText(storagePath, { exact: true })).toHaveCount(0);
  await pickCatalog();
  const localRemoval = await askRemoval();
  await expect(localRemoval).toContainText(/original plugin folder|원본 폴더/);
  await captureCleanup("local", "light");
  await captureCleanup("local", "dark");
  await page.keyboard.press("Escape");
  await expect(localRemoval).toBeHidden();
  if (screenshots) {
    await page.unroute("**/api/document", startExample);
    await page.unroute("**/api/plugins", officialExample);
    await page.evaluate(() => localStorage.removeItem("litzio.recentFolders.v2"));
    await setCaptureLanguage("en");
  }
  await openSources();
  await panel.getByRole("button", { name: "Add source…", exact: true }).click();
  await page.getByLabel("Folder path or web address").fill(sourceFixture.newSource);
  await page.getByRole("dialog").getByRole("button", { name: "Add", exact: true }).click();
  const createSource = page.getByRole("dialog", { name: "Create a new plugin source?" });
  await createSource.getByLabel("Source name").fill("New team source");
  await createSource.getByRole("button", { name: "Create", exact: true }).click();
  await expect(panel.getByLabel("Source address", { exact: true }).locator("option:checked")).toHaveText("New team source");
  const publishPicker = panel.getByRole("button", { name: "Publish my plugins…", exact: true });
  const publishDialog = page.getByRole("dialog", { name: "Publish my plugins", exact: true });
  const publishButton = row().getByRole("button", { name: "Publish Catalog screen fixture", exact: true });
  const expectOutsidePicker = async () => {
    await publishPicker.click();
    await expect(publishDialog).toBeVisible();
    await expect(publishDialog.getByRole("checkbox", { name: /Catalog screen fixture/ })).toHaveCount(0);
    await publishDialog.getByRole("button", { name: "Cancel" }).click();
  };
  const refreshSource = () => panel.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(panel.getByText("This source has no plugins")).toBeVisible();
  await expect(row()).toHaveCount(0);
  await publishPicker.click();
  const publishSelected = publishDialog.getByRole("button", { name: /Publish selected/ });
  await expect(publishSelected).toBeDisabled();
  await publishDialog.getByRole("checkbox", { name: "Select all plugins" }).check();
  await expect(publishDialog.getByRole("checkbox", { name: /Catalog screen fixture/ })).toBeChecked();
  await publishSelected.click();
  await expect(row().getByText("In sync", { exact: true })).toBeVisible();
  await expect(row().getByText("Source 1.0.0 · This PC 1.0.0", { exact: true })).toBeVisible();
  await expect(publishButton).toBeHidden();
  // A different bundle at the same version, with the publishing origin unchanged.
  cli("publish", sourceFixture.directory, "--to", sourceFixture.newSource, "--min-sdk", "0.1.0");
  await refreshSource();
  await expect(row().getByText("Source is newer")).toBeVisible();
  await expectOutsidePicker();
  const receive = row().getByRole("button", { name: "Get Catalog screen fixture from this source", exact: true });
  await receive.click();
  const replaceDialog = page.getByRole("dialog", { name: "Trust and get from this source?", exact: true });
  await expect(replaceDialog.getByText(/Settings and data are kept/)).toBeVisible();
  await expect(replaceDialog.getByText(/original folder will be disconnected/)).toBeVisible();
  await replaceDialog.getByRole("button", { name: "Get from this source", exact: true }).click();
  await expect(row().getByText("Installed", { exact: true })).toBeVisible();
  const moreFor = (name = "Catalog screen fixture") => row(name).getByRole("button", { name: "More actions for " + name, exact: true });
  await moreFor().click();
  const unpublish = menu("Unpublish…");
  await unpublish.click();
  const unpublishDialog = page.getByRole("dialog", { name: "Unpublish plugin?", exact: true });
  await expect(unpublishDialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  if (screenshots) {
    await page.mouse.move(0, 0);
    await captureUnpublish("confirm", "1440-light");
    await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    await captureUnpublish("confirm", "1440-dark");
    await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
  }
  if (screenshots) {
    await unpublishDialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.route("**/api/plugins", officialExample);
    await setCaptureLanguage("ko");
    await openSources();
    await row().getByRole("button", { name: "Catalog screen fixture 더 보기" }).click();
    await menu("배포 제거…").click();
  }
  // The Host tests exercise deletion failures. Here vary the remainder across responses.
  const retries = [];
  let failedFiles, removalSource;
  const cleanupResponse = async route => {
    const body = route.request().postDataJSON();
    if (body?.action !== "unpublish" && body?.action !== "cleanup-bundles") return route.fallback();
    const response = await route.fetch();
    const result = await response.json();
    if (body.action === "unpublish") {
      removalSource = body.source;
      failedFiles = [result.entry.file, result.entry.file.replace(".litzio-plugin.tgz", ".about.json")];
    } else retries.push(body);
    const unreferencedFiles = failedFiles.slice(retries.length);
    await route.fulfill({ response, json: { ...result, unreferencedFiles, unreferencedBundles: unreferencedFiles.length } });
  };
  await page.route("**/api/plugins", cleanupResponse);
  await page.getByRole("dialog").getByRole("button", { name: /^(Unpublish|배포 제거)$/ }).click();
  await expect(unpublishDialog).toBeHidden();
  await expect(panel.getByText(/This source has no plugins|이 배포처에 플러그인이 없습니다/)).toBeVisible();
  await expect(row()).toHaveCount(0);
  await expect(unpublish).toBeHidden();
  await expect(retryDeletion).toBeVisible();
  for (const file of failedFiles) await expect(page.getByText(file, { exact: true })).toBeVisible();
  await captureCleanup("bundles", "light");
  await captureCleanup("bundles", "dark");
  await captureCleanup("bundles", "dark", 1920);
  await captureCleanup("bundles", "dark", 640);
  await retryDeletion.click();
  await expect(page.getByText(failedFiles[0], { exact: true })).toHaveCount(0);
  await expect(page.getByText(failedFiles[1], { exact: true })).toBeVisible();
  await retryDeletion.click();
  await expect(retryDeletion).toHaveCount(0);
  await expect(page.getByText(failedFiles[1], { exact: true })).toHaveCount(0);
  expect(retries).toEqual([failedFiles, failedFiles.slice(1)].map(files => ({ action: "cleanup-bundles", source: removalSource, files })));
  await page.unroute("**/api/plugins", cleanupResponse);
  if (screenshots) {
    await page.unroute("**/api/plugins", officialExample);
    await page.setViewportSize({ width: 1440, height: 900 });
    await setCaptureLanguage("en");
    await openSources();
  }
  cli("unregister", catalogId);
  cli("install", sourceFixture.directory);
  await page.evaluate(() => window.dispatchEvent(new Event("plugins-changed")));
  await addSource(sourceFixture.source, false, true);
  const sync = row().getByRole("button", { name: "Sync Catalog screen fixture…", exact: true });
  const syncDialog = page.getByRole("dialog", { name: /Which copy of Catalog screen fixture/ });
  await expect(row().getByText("No publish record")).toBeVisible();
  await expectOutsidePicker();
  await expect(publishButton).toHaveCount(0);
  await expect(receive).toHaveCount(0);
  await sync.click();
  await expect(syncDialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await syncDialog.getByRole("radio", { name: /Publish my copy/ }).check();
  await expect(syncDialog.getByText(/Others will get this version/)).toBeVisible();
  await syncDialog.getByRole("button", { name: "Publish plugin", exact: true }).click();
  await expect(row().getByText("In sync", { exact: true })).toBeVisible();
  sourceFixture.editScreen("Catalog screen third");
  await refreshSource();
  await expect(row().getByText("This PC is newer")).toBeVisible();
  await publishButton.click();
  await expect(row().getByText("In sync", { exact: true })).toBeVisible();
  sourceFixture.editScreen("Catalog screen fourth");
  cli("publish", sourceFixture.directory, "--to", sourceFixture.source);
  await refreshSource();
  await expect(row().getByText("Both changed")).toBeVisible();
  await expectOutsidePicker();
  await captureSource("receive");
  if (screenshots) {
    await page.mouse.move(0, 0);
    await captureUnpublish("row", "1440-light");
    await page.setViewportSize({ width: 1920, height: 1080 });
    await captureUnpublish("row", "1920-light");
    await page.setViewportSize({ width: 640, height: 900 });
    await setCaptureLanguage("ko");
    await openSources();
    await page.getByLabel("배포처 주소", { exact: true }).selectOption({ label: "Team plugins" });
    const moreKorean = row().getByRole("button", { name: "Catalog screen fixture 더 보기", exact: true });
    await moreKorean.click();
    const unpublishKorean = menu("배포 제거…");
    await expect(unpublishKorean).toBeVisible();
    await expect(unpublishKorean).toHaveText("배포 제거…");
    await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    await page.mouse.move(0, 0);
    await captureUnpublish("row", "640-dark-ko");
    await unpublishKorean.click();
    const koreanDialog = page.getByRole("dialog", { name: "플러그인 배포를 제거할까요?", exact: true });
    await expect(koreanDialog.getByRole("button", { name: "배포 제거", exact: true })).toBeVisible();
    await captureUnpublish("confirm", "640-dark-ko");
    await koreanDialog.getByRole("button", { name: "취소", exact: true }).click();
    await page.setViewportSize({ width: 1440, height: 900 });
    await setCaptureLanguage("en");
    await openSources();
    await panel.getByLabel("Source address", { exact: true }).selectOption({ label: "Team plugins" });
  }
  // Import a real archive through the Host. Keep two other rows to show the
  // comparison with a differing archive and exclusion of a catalog-only installation.
  const [notes, layout] = sourceFixture.other;
  cli("publish", sourceFixture.directory, "--to", sourceFixture.official);
  cli("publish", notes.directory, "--to", sourceFixture.official);
  cli("publish", layout.directory, "--to", sourceFixture.official);
  cli("publish", layout.directory, "--to", sourceFixture.newSource, "--platform", "unsupported-cpu");
  cli("install", notes.id, "--source", officialId);
  await page.evaluate(() => window.dispatchEvent(new Event("plugins-changed")));
  await sourceSelect.selectOption({ label: "New team source" });
  // Only the local plugin is new here. Importing the official copy below requires a direction choice afterwards.
  await publishPicker.click();
  await expect(publishDialog.getByRole("checkbox", { name: /Catalog screen fixture/ })).toBeVisible();
  await expect(publishDialog.getByRole("checkbox", { name: /Notes export/ })).toHaveCount(0);
  await publishDialog.getByRole("button", { name: "Cancel" }).click();
  const importButton = panel.getByRole("button", { name: "Import from official source…", exact: true });
  await importButton.click();
  const importDialog = page.getByRole("dialog", { name: "Import from official source…", exact: true });
  await expect(importDialog.getByRole("checkbox", { name: /Catalog screen fixture/ })).toBeVisible();
  await importDialog.getByRole("checkbox", { name: "Select all plugins", exact: true }).check();
  await expect(importDialog.getByRole("checkbox", { name: /Notes export/ })).toBeChecked();
  await importDialog.getByRole("checkbox", { name: /Notes export/ }).uncheck();
  await importDialog.getByRole("checkbox", { name: /Layout preview/ }).uncheck();
  const captureMirror = name => page.screenshot({
    path: `tmp/plugin-mirror-2279/${name}.png`,
    style: ".plugin-source-location, .activity-bar-status, .document-path, .sidebar-folder-name, .document-start-folder-path, .document-tab-name { visibility: hidden !important; }",
  });
  if (screenshots) {
    await page.mouse.move(0, 0);
    for (const theme of ["light", "dark"]) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      await captureMirror("dialog-1440-" + theme);
    }
  }
  await importDialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(importDialog).toBeHidden();
  const statusHint = name => row(name).locator('[data-slot="tooltip-trigger"][aria-description]');
  await expect(statusHint()).toHaveAccessibleDescription(/Matches official source/);
  await expect(statusHint(layout.name)).toHaveAccessibleDescription(/New version in official source/);
  await expect(row(notes.name)).toHaveCount(0);
  await expect(row().getByText("No publish record")).toBeVisible();
  await publishPicker.click();
  await expect(publishDialog.getByText("No new or locally changed plugins to publish")).toBeVisible();
  await expect(publishDialog.getByRole("checkbox")).toHaveCount(0);
  await expect(publishSelected).toBeDisabled();
  await publishDialog.getByRole("button", { name: "Cancel" }).click();
  if (screenshots) {
    for (const theme of ["light", "dark"]) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      await captureMirror("list-1440-" + theme);
    }
    await page.setViewportSize({ width: 1920, height: 1080 });
    await captureMirror("list-1920-dark");
    await page.setViewportSize({ width: 640, height: 900 });
    await setCaptureLanguage("ko");
    await openSources();
    await page.getByLabel("배포처 주소", { exact: true }).selectOption({ label: "New team source" });
    await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    await expect(statusHint()).toHaveAccessibleDescription(/공식과 같음/);
    await expect(statusHint(layout.name)).toHaveAccessibleDescription(/공식에 새 버전/);
    await page.locator("#tab-plugin-sources").evaluate(tab => tab.scrollIntoView({ block: "start" }));
    await captureMirror("list-640-dark-ko");
    await page.setViewportSize({ width: 1440, height: 900 });
    await setCaptureLanguage("en");
    await openSources();
  }
  await sourceSelect.selectOption({ label: "New team source" });
  await moreFor(layout.name).click();
  await menu("Import official version").click();
  await expect(importDialog.getByRole("checkbox", { name: /Layout preview/ })).toBeChecked();
  await importDialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(statusHint(layout.name)).toHaveAccessibleDescription(/Matches official source/);
  cli("unregister", notes.id);
  await page.evaluate(() => window.dispatchEvent(new Event("plugins-changed")));
  await sourceSelect.selectOption({ label: "Team plugins" });
  await sync.click();
  await expect(syncDialog.getByRole("radio", { name: /Get from this source/ })).toBeChecked();
  await expect(syncDialog.getByText(/Settings and data are kept/)).toBeVisible();
  await expect(syncDialog.getByText(/original folder will be disconnected/)).toBeVisible();
  await captureSource("receive-confirm");
  await syncDialog.getByRole("button", { name: "Get from this source", exact: true }).click();
  await expect(row().getByText("Installed", { exact: true })).toBeVisible();
  await expect(publishButton).toBeHidden();
  await captureSource("received");
  await pickCatalog();
  await expect(installedCatalog.getByText(/· Team plugins$/)).toBeVisible();
  cli("sources", "remove", sourceFixture.source);
  cli("sources", "remove", sourceFixture.newSource);
  cli("unregister", catalogId);
  await closeManager();
  await page.evaluate(() => window.dispatchEvent(new Event("plugins-changed")));

  const web = await sourceFixture.web();
  const webPanel = panel;
  const webRow = webPanel.getByRole("region", { name: "Catalog screen fixture", exact: true });
  const captureWeb = async (name, theme) => {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    await page.mouse.move(0, 0);
    await page.screenshot({ path: `tmp/plugin-sources-2124/web-${name}-1440-${theme}-ko.png`,
      mask: [page.locator(".activity-bar-status, .document-path, .sidebar-folder-name, .document-start-folder-path")] });
  };
  const sourceChecks = [];
  const recordSourceCheck = request => {
    if (request.method() !== "POST" || !request.url().endsWith("/api/plugins")) return;
    const { action } = request.postDataJSON();
    if (["source-writable", "source-publications"].includes(action)) sourceChecks.push(action);
  };
  try {
    await setCaptureLanguage(screenshots ? "ko" : "en");
    const viewport = page.viewportSize();
    if (screenshots) await page.setViewportSize({ width: 1440, height: 900 });
    page.on("request", recordSourceCheck);
    await openSources();
    await webPanel.getByRole("button", { name: /^(Add source…|배포처 추가…)$/ }).click();
    const webDialog = page.getByRole("dialog", { name: /^(Add plugin source|플러그인 배포처 추가)$/ });
    await webDialog.getByRole("textbox", { name: /^(Folder path or web address|폴더 경로 또는 웹 주소)$/ }).fill(web.address);
    await webDialog.getByRole("button", { name: /^(Add|추가)$/ }).click();
    await expect(webPanel.getByRole("combobox", { name: /^(Source address|배포처 주소)$/ }).locator("option:checked")).toHaveText("Team web source");
    await expect(webPanel.getByText(web.address + "/", { exact: true })).toBeVisible();
    await expect(webPanel.getByText(/^(Read-only|읽기 전용)$/)).toBeVisible();
    await expect(webRow.getByRole("button", { name: /^(Install Catalog screen fixture|Catalog screen fixture 설치)$/ })).toBeVisible();
    await expect(webPanel.getByRole("button", { name: /Publish|올리기/ })).toHaveCount(0);
    if (screenshots) {
      await captureWeb("list", "dark");
      await captureWeb("list", "light");
    }
    await webRow.getByRole("button", { name: /^(Install Catalog screen fixture|Catalog screen fixture 설치)$/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: /^(Trust and install|믿고 설치)$/ }).click();
    if (screenshots) {
      await expect(webRow.locator(".plugin-apply-metric")).toHaveText(/\d.*\/.*\d/);
      await captureWeb("installing", "light");
      web.finishDownload();
    }
    await expect(webRow.getByText(/^(Installed|설치됨)$/)).toBeVisible();
    expect(sourceChecks).toEqual([]);
    const initial = cli("sources", "list").sources;
    const teamWeb = initial.find(source => source.path === web.address + "/");
    expect(teamWeb).toBeDefined();
    expect((await web.addThroughCli()).source).toEqual(teamWeb);
    expect(cli("sources", "list").sources).toEqual(initial);
    await page.setViewportSize(viewport);
  } finally {
    page.off("request", recordSourceCheck);
    await web.close();
  }
  cli("sources", "remove", web.address);
  cli("unregister", catalogId);
  await setCaptureLanguage("en");

  pluginFixture.cli(["plugins", "register", pluginFixture.directory]);
  await page.evaluate(() => window.dispatchEvent(new Event("plugins-changed")));
  await pickDrive();
  await more.click();
  await menu("Add from local folder…").click();
  await page.getByRole("dialog").getByRole("button", { name: "Edit path", exact: true }).click();
  await page.getByTestId("folder-path").fill(pluginFixture.directory);
  // Deliver the same list refresh used after settings changes while the user is
  // editing the picker. A changed description proves the refreshed React UI committed.
  await page.route("**/api/plugins", async route => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch({ headers: { ...route.request().headers(), Connection: "close" } });
    const value = await response.json();
    value.plugins.find(plugin => plugin.id === "fixture.drive").description = "Refreshed during plugin draft";
    await route.fulfill({ response, json: value });
  });
  await page.evaluate(() => window.dispatchEvent(new Event("plugins-changed")));
  const refreshedRow = page.locator('.plugin-item[aria-label="Drive fixture"]');
  await expect(refreshedRow.locator(".plugin-pick .type-helper")).toHaveText("Refreshed during plugin draft");
  await expect(page.locator(".plugin-title .type-helper")).toHaveText("Version 1.2.3 · Local folder");
  await expect(page.getByTestId("folder-path")).toHaveValue(pluginFixture.directory);
  await expect(page.getByTestId("folder-path")).toBeFocused();
  await page.unrouteAll({ behavior: "wait" });
  const responseFor = action => page.waitForResponse(response => response.url().endsWith("/api/plugins") && response.request().postDataJSON()?.action === action);
  const registration = responseFor("register");
  await page.getByTestId("folder-open").click();
  expect((await registration).ok()).toBe(true);
  await expect(page.getByTestId("folder-path")).not.toBeVisible();
  await pickDrive();
  await expect(page.getByRole("switch", { name: "Enable Drive fixture", exact: true })).toBeEnabled();
  const catalog = pluginFixture.cli(["plugins", "list"]);
  const registered = catalog.plugins.find(p => p.id === "fixture.drive");
  expect(catalog.pluginSdkVersion).toMatch(/^\d+\.\d+\.\d+/);
  await driveDetail.locator("summary").click();
  await expect(page.getByText(`Plugin SDK ${catalog.pluginSdkVersion}`, { exact: true })).toBeVisible();
  expect(registered.running).toBe(false);
  await pickDrive();
  if (registered.secrets.supported) {
    await expectSecretState("Not configured");
    await secretInput.fill("browser-isolated-secret");
    await openSources();
    await pickDrive();
    await expect(secretInput).toHaveValue("browser-isolated-secret");
    const inputTop = () => secretInput.evaluate(input => input.getBoundingClientRect().top - input.closest("form").getBoundingClientRect().top);
    const neutralTop = await inputTop();
    const list = Promise.withResolvers();
    const holdList = async route => {
      await list.promise;
      await route.continue();
    };
    await page.route("**/api/plugins", holdList);
    await saveSecret(async () => {
      try {
        await expect(secretInput).toBeEnabled();
        await expectSecretState("Saving…");
        expect(await inputTop()).toBe(neutralTop);
      } finally {
        list.resolve();
      }
    });
    await expectSecretState("Configured");
    await page.unroute("**/api/plugins", holdList);
    expect(await inputTop()).toBe(neutralTop);
    await expect(page.locator(".settings-row").filter({ has: secretInput }).getByRole("status")).toHaveText("Configured");
    const status = pluginFixture.cli(["plugins", "secret-status", "fixture.drive"]);
    expect(status.secrets.declarations[0].configured).toBe(true);
    expect(JSON.stringify(status)).not.toContain("browser-isolated-secret");
    for (const width of [1440, 640]) {
      await page.setViewportSize({ width, height: 900 });
      if (screenshots) {
        // Before baseline removes only the new additive secret section; no source checkout changes.
        const section = await page.getByRole("region", { name: "Plugin secrets", exact: true }).elementHandle();
        await section.evaluate(el => { el.style.display = "none"; });
        await page.screenshot({ path: `tmp/plugin-stage1/secrets-before-${width}.png` });
        await section.evaluate(el => { el.style.removeProperty("display"); });
        await page.screenshot({ path: `tmp/plugin-stage1/secrets-${width}.png` });
      }
    }
    // Keep the two-field fixture across periodic list refreshes until the replacement responds.
    let replacing = true;
    const damagedList = async route => {
      if (!replacing) return route.continue();
      const response = await route.fetch({ headers: { ...route.request().headers(), Connection: "close" } });
      const json = await response.json();
      const { declarations } = json.plugins.find(p => p.id === "fixture.drive").secrets;
      declarations[0].error = "Damaged";
      declarations.push({ id: "backup", title: "Backup token", configured: false });
      await route.fulfill({ response, json });
    };
    await page.route("**/api/plugins", damagedList);
    await page.evaluate(() => window.dispatchEvent(new Event("plugins-changed")));
    const backup = page.getByLabel("Backup token", { exact: true });
    const tokenForm = page.locator(".plugin-secret-form").filter({ has: secretInput });
    const damage = tokenForm.getByRole("button", { name: "Plugin status details" });
    await expect(damage).toBeVisible();
    const damagedTop = await inputTop();
    await expect(backup).toHaveAccessibleDescription("Not configured");
    const release = Promise.withResolvers();
    await page.route("**/api/plugins/secrets", async route => {
      await release.promise;
      await route.fulfill({ json: {} });
    }, { times: 1 });
    try {
      await secretInput.fill("replacement-token");
      await tokenForm.getByRole("button", { name: "Save secret" }).click();
      await expectSecretState("Saving…");
      await expect(tokenForm.locator('[data-tone="progress"]')).toBeVisible();
      await expect(damage).toHaveCount(0);
      expect(await inputTop()).toBe(damagedTop);
      await expect(tokenForm.getByRole("button", { name: "Delete secret" })).toBeDisabled();
      await expect(backup).toHaveAccessibleDescription("Not configured");
      await expect(backup).toBeDisabled();
    } finally {
      replacing = false;
      release.resolve();
    }
    await expect(backup).toHaveCount(0);
    await page.unroute("**/api/plugins", damagedList);
    await expectSecretState("Configured");
    expect(await inputTop()).toBe(damagedTop);
    pluginFixture.corruptSecret();
    await page.reload(); await openManager();
    await pickDrive();
    await expectSecretState("Unavailable or damaged");
    const secretDetails = page.locator(".plugin-secret-form").filter({ has: secretInput }).getByRole("button", { name: "Plugin status details" });
    const damagedSecret = "Unable to read this secret. Delete or replace it.";
    await expect(secretDetails).toHaveAccessibleDescription(damagedSecret);
    await secretInput.focus();
    await page.keyboard.press("Shift+Tab");
    await expect(secretDetails).toBeFocused();
    await expect(page.locator('[data-slot=tooltip-content][data-open]').filter({ hasText: damagedSecret })).toBeVisible();
    await expect(page.getByRole("button", { name: "Delete secret", exact: true })).toBeEnabled();
    await deleteSecret();
    await expectSecretState("Not configured");
    await secretInput.fill("browser-repaired-secret");
    await saveSecret();
    await expectSecretState("Configured");
    await deleteSecret({ cancelFirst: true });
    await expectSecretState("Not configured");
  } else {
    await expect(page.getByText("Plugin secrets require a Windows Host", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save secret", exact: true })).toBeDisabled();
  }
  await expect(driveDetail).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  const toggle = page.getByRole("switch", { name: "Enable Drive fixture", exact: true });
  await toggle.click();
  const confirmation = page.getByRole("dialog", { name: "Trust and enable Drive fixture?", exact: true });
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toHaveAccessibleDescription("This plugin runs with the Host OS permissions. Updates will not ask for trust again.");
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(toggle).not.toBeChecked();
  const cancelled = pluginFixture.cli(["plugins", "list"]).plugins.find(p => p.id === "fixture.drive");
  expect(cancelled.trusted).toBe(false); expect(cancelled.enabled).toBe(false);
  await toggle.click();
  await expect(confirmation).toBeVisible();
  if (screenshots) for (const width of [1440, 640]) {
    await page.setViewportSize({ width, height: 900 });
    await page.keyboard.press("Escape");
    await page.evaluate(width => { localStorage.setItem("litzio.uiLanguage", width === 640 ? "ko" : "en"); localStorage.setItem("litzio.theme", width === 640 ? "dark" : "light"); }, width);
    await page.reload();
    await page.getByRole("button", { name: width === 640 ? "플러그인" : "Plugins", exact: true }).click();
    await page.screenshot({ path: `tmp/plugin-list-1379/list-${width}.png`, mask: [page.locator(".activity-bar-status")] });
    await pickDrive();
    await page.getByText(width === 640 ? "상세 정보" : "Details", { exact: true }).click();
    await page.screenshot({ path: `tmp/plugin-list-1379/detail-${width}.png`, mask: [page.locator(".activity-bar-status")] });
    await page.getByRole("switch", { name: width === 640 ? "Drive fixture 활성화" : "Enable Drive fixture", exact: true }).click();
    await page.screenshot({ path: `tmp/plugin-list-1379/confirmation-${width}.png`, mask: [page.locator(".activity-bar-status")] });
  }
  if (screenshots) {
    await page.evaluate(() => { localStorage.setItem("litzio.uiLanguage", "en"); localStorage.setItem("litzio.theme", "light"); });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload(); await pickDrive(); await toggle.click();
  }
  const approved = page.waitForRequest(request => request.url().endsWith("/api/plugins") && request.method() === "POST" && request.postDataJSON()?.action === "enable" && request.postDataJSON()?.trust === true);
  await confirmation.getByRole("button", { name: "Trust and enable", exact: true }).click();
  expect((await approved).postDataJSON().registrationId).toBe(registered.registrationId);
  await expect(confirmation).not.toBeVisible();
  await expect(toggle).toBeChecked();
  await expect(driveDetail.getByRole("button", { name: "Open", exact: true })).toBeVisible();
  const installed = pluginFixture.cli(["plugins", "list"]).plugins.find(p => p.id === "fixture.drive");
  expect(installed.running).toBe(true);
  expect(installed.version).toBe("1.2.3");
  await returnToObserver();
  await expect(observer.getByTestId('activity-bar').getByRole('button', { name: 'Drive fixture', exact: true })).toBeVisible();
  const storageScreen = observer.getByTestId("view-workspace").filter({ visible: true });
  const bell = observer.getByRole("button", { name: "Notifications", exact: true });
  const list = observer.locator("#notification-list");
  const cardText = message => list.getByText(message, { exact: true });
  const reportReady = "새 보고서가 준비되었습니다.";
  const expectStandingInfo = async () => {
    await expect(storageScreen).toHaveCount(0);
    await expect(bell).toHaveAccessibleDescription("Notifications: Information, 1");
    await expect(bell).toHaveAttribute("aria-expanded", "false");
  };
  await expectStandingInfo();
  const notificationList = cli("notifications");
  expect(notificationList.receipt.operation).toBe("plugins.notifications");
  expect(notificationList.notifications.map(({ id }) => id)).toEqual(["report-ready"]);
  await observer.reload();
  await expectStandingInfo();
  await bell.click();
  const readyCard = list.getByRole("listitem").filter({ hasText: reportReady });
  await expect(readyCard.getByText("Drive fixture", { exact: true })).toBeVisible();
  await readyCard.getByRole("button", { name: "Open plugin screen", exact: true }).click();
  await expect(storageScreen.getByText("Notification: report-ready", { exact: true })).toBeVisible();
  await expect(storageScreen.getByText("Runtime fixture", { exact: true })).toBeVisible();

  if (screenshots) {
    await storageScreen.getByRole("button", { name: "Send fixture warning", exact: true }).click();
    await expect(cardText("보고서의 검토 항목을 확인하세요.")).toBeVisible();
    await observer.getByRole("button", { name: "Close Drive fixture", exact: true }).click();
    await observer.setViewportSize({ width: 1440, height: 900 });
    for (const theme of ["light", "dark"]) {
      await observer.evaluate(theme => { localStorage.setItem("litzio.uiLanguage", "ko"); localStorage.setItem("litzio.theme", theme); }, theme);
      await observer.reload();
      await expect(cardText(reportReady)).toBeVisible();
      await expect(cardText("보고서의 검토 항목을 확인하세요.")).toBeVisible();
      await observer.screenshot({ path: `tmp/plugin-node-notifications-2205/1440-${theme}.png`, animations: "disabled",
        mask: [observer.locator(".activity-bar-status, .document-path, .sidebar-folder-name, .document-start-folder-path, .document-tab-name")] });
    }
    await observer.evaluate(() => { localStorage.setItem("litzio.uiLanguage", "en"); localStorage.setItem("litzio.theme", "light"); });
    await observer.reload();
    await readyCard.getByRole("button", { name: "Open plugin screen", exact: true }).click();
  }
  await storageScreen.getByRole("button", { name: "Clear fixture notifications", exact: true }).click();
  await expect(bell).toHaveAccessibleDescription("Notifications: none");
  const rejectEdit = storageScreen.getByRole("button", { name: "Reject edit", exact: true });
  await rejectEdit.click();
  await expect(cardText("Wire edit rejected (1)")).toBeVisible();
  await rejectEdit.click();
  const rejection = cardText("Wire edit rejected (2)");
  await expect(cardText("Wire edit rejected (1)")).toBeHidden();
  await expect(rejection).toBeVisible();
  const rejectionCard = list.getByRole("listitem").filter({ has: observer.getByText("Wire edit rejected (2)", { exact: true }) });
  await expect(rejectionCard.getByText("Drive fixture", { exact: true })).toBeVisible();
  if (screenshots) {
    await observer.setViewportSize({ width: 1440, height: 900 });
    await observer.screenshot({ path: "tmp/screen-notifications-2056/1440-light.png", animations: "disabled",
      mask: [observer.locator(".activity-bar-status, .document-path, .sidebar-folder-name, .document-start-folder-path")] });
  }
  await bell.press("Enter");
  await expect(rejection).toBeHidden();
  await bell.press("Enter");
  await expect(rejection).toBeVisible();
  await rejectionCard.getByRole("button", { name: "Dismiss notification", exact: true }).click();
  await expect(rejection).toBeHidden();
  await rejectEdit.click();
  await expect(cardText("Wire edit rejected (3)")).toBeVisible();

  const startRun = storageScreen.getByRole("button", { name: "Start run", exact: true });
  const failRun = storageScreen.getByRole("button", { name: "Fail run", exact: true });
  for (const id of [1, 2]) {
    await startRun.click();
    await expect(storageScreen.locator("output")).toHaveText(`Run ${id} started`);
    await expect(cardText(`Run ${id} uses default settings`)).toBeVisible();
    await failRun.click();
    await failRun.click();
    await expect(cardText(`Run ${id} failed`)).toBeVisible();
  }
  await observer.keyboard.press("F11");
  await expect(observer.getByRole("button", { name: "Exit full screen" })).toBeVisible();
  await expect(cardText("Run 2 failed")).toBeVisible();
  await observer.keyboard.press("F11");
  // Malformed items from plugin code are dropped instead of crashing the window-level center.
  await storageScreen.getByRole("button", { name: "Send malformed", exact: true }).click();
  await expect(cardText("Valid among malformed")).toBeVisible();
  await expect(cardText("Screen information")).toBeVisible();
  await expect(cardText("Run 2 failed")).toBeVisible();
  await expect(cardText("Empty id")).toHaveCount(0);
  await expect(cardText("Unknown severity")).toHaveCount(0);

  await storageScreen.getByRole("button", { name: "Prepare storage" }).click();
  await expect(storageScreen.locator("output")).toHaveText("Handler draft");
  const storageReply = method => observer.waitForResponse(response => {
    if (!response.url().endsWith("/api/plugins") || response.request().method() !== "POST") return false;
    const body = response.request().postDataJSON();
    return body.action === "screen-storage" && body.method === method;
  });
  const savedOnClose = Promise.all(["set", "delete"].map(async method => {
    const response = await storageReply(method);
    expect((await response.json()).receipt.outcome).toBe("success");
  }));
  await observer.getByRole("button", { name: "Close Drive fixture", exact: true }).click();
  await savedOnClose;
  await expect(bell).toHaveAccessibleDescription("Notifications: none");
  await observer.getByTestId("activity-bar").getByRole("button", { name: "Drive fixture", exact: true }).click();
  await storageScreen.getByRole("button", { name: "Read saved view" }).click();
  await expect(storageScreen.locator("output")).toHaveText("Saved on close");
  await rejectEdit.click();
  await expect(cardText("Wire edit rejected (1)")).toBeVisible();
  pluginFixture.editScreenForReload();
  pluginFixture.cli(["plugins", "reload", "fixture.drive"]);
  await expect(observer.getByText("Reloaded runtime fixture", { exact: true })).toBeVisible();
  await expect(bell).toHaveAccessibleDescription("Notifications: none");
  const readSnapshot = async value => {
    const screen = observer.getByTestId("view-workspace").filter({ visible: true });
    await screen.getByRole("button", { name: "Read installed value" }).click();
    await expect(screen.locator("output")).toHaveText(value);
  };
  pluginFixture.editSource();
  await expect(observer.getByText("Reloaded runtime fixture", { exact: true })).toBeVisible();
  await readSnapshot("Original value");
  await page.bringToFront();
  // Settings finds the edited source and applies it to the same registration.
  await pickDrive();
  const driveRow = sidebar.getByRole("region", { name: "Drive fixture", exact: true });
  await page.locator(".plugin-list").getByRole("button", { name: "Check for updates", exact: true }).click();
  await expect(driveRow.getByRole("status").filter({ hasText: "New version" })).toBeVisible();
  if (screenshots) {
    for (const [width, theme] of [[1440, "light"], [1440, "dark"], [640, "light"]]) {
      await page.evaluate(theme => { localStorage.setItem("litzio.uiLanguage", "ko"); localStorage.setItem("litzio.theme", theme); }, theme);
      await page.setViewportSize({ width, height: 900 });
      await page.reload();
      await page.getByRole("button", { name: "플러그인", exact: true }).click();
      await expect(driveRow.getByRole("status").filter({ hasText: "새 버전" })).toBeVisible();
      await pickDrive();
      await page.locator("#panel-plugins").screenshot({ path: `tmp/plugin-local-update-1750/after-${width}-${theme}.png` });
    }
    await page.evaluate(() => { localStorage.setItem("litzio.uiLanguage", "en"); localStorage.setItem("litzio.theme", "light"); });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload(); await pickDrive();
  }
  const updated = page.waitForResponse(response => response.url().endsWith("/api/plugins") && response.request().postDataJSON()?.action === "update");
  await driveDetail.getByRole("button", { name: "Update", exact: true }).click();
  expect((await (await updated).json()).receipt.operation).toBe("plugins.update");
  await expect(driveDetail.getByRole("button", { name: "Update", exact: true })).toHaveCount(0);
  await expect(driveDetail.getByRole("button", { name: "Open", exact: true })).toBeVisible();
  expect(pluginFixture.cli(["plugins", "check-updates", "fixture.drive"]).updates[0].available).toBe(false);
  const measureCenter = async locator => {
    const { y, height } = await locator.boundingBox();
    return y + height / 2;
  };
  const verifyPluginAlignment = async (ko, theme) => {
    const list = page.locator(".plugin-list");
    const updateName = ko ? "업데이트 확인" : "Check for updates";
    const statusName = ko ? "최신 버전" : "Up to date";
    const listCheck = list.getByRole("button", { name: updateName, exact: true });
    await listCheck.click();
    const latestIn = scope => scope.getByText(statusName, { exact: true });
    await expect(latestIn(list)).toBeVisible();
    await pickDrive();
    const explanation = ko ? "플러그인은 이 Host의 OS 권한으로 실행됩니다. 신뢰하는 코드만 활성화하세요." : "Plugins run on this Host with its OS permissions. Enable only code you trust.";
    const info = driveDetail.locator("details").filter({ hasText: explanation });
    await info.evaluate(el => { el.open = false; });
    await expect(info.getByText(explanation)).toBeHidden();
    await info.locator("summary").press("Enter");
    await expect(info.getByText(explanation)).toBeVisible();
    await expect(latestIn(driveDetail)).toBeVisible();
    const actions = driveDetail.locator(".plugin-actions");
    const geometry = {
      listActions: await measureCenter(listCheck) - await measureCenter(list.locator(".panel-header-actions button").last()),
      switchAndMenu: await measureCenter(actions.getByRole("switch")) - await measureCenter(actions.getByRole("button", { name: ko ? "더 보기" : "More", exact: true })),
    };
    for (const [part, offset] of Object.entries(geometry)) expect(Math.abs(offset), part).toBeLessThan(1);
    return geometry;
  };
  const alignment = {};
  if (screenshots) {
    for (const theme of ["light", "dark"]) {
      await page.evaluate(theme => { localStorage.setItem("litzio.uiLanguage", "ko"); localStorage.setItem("litzio.theme", theme); }, theme);
      await page.reload();
      await page.getByRole("button", { name: "플러그인", exact: true }).click();
      alignment[theme] = await verifyPluginAlignment(true, theme);
    }
    await page.evaluate(() => { localStorage.setItem("litzio.uiLanguage", "en"); localStorage.setItem("litzio.theme", "light"); });
    await page.reload();
    await pickDrive();
  } else {
    await verifyPluginAlignment(false, "light");
  }
  await returnToObserver();
  await expect(observer.getByText('Updated runtime fixture', { exact: true })).toBeVisible();
  await readSnapshot("Updated value");
  await page.bringToFront();
  for (const width of [1440, 640]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.locator('#panel-plugins').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(driveDetail).toBeVisible();
    if (width === 640) {
      await openManager();
      await expect(driveRow).toBeVisible();
      await pickDrive();
      await expect(sidebar).toBeHidden();
      await expect(driveDetail).toBeVisible();
      const row = driveDetail.locator(".shared-row").filter({ has: page.getByLabel("Connection label", { exact: true }) });
      expect(await row.evaluate(n => Math.abs(n.querySelector(".settings-label").getBoundingClientRect().left - n.querySelector(".settings-row-control").getBoundingClientRect().left) < 1)).toBe(true);
      await openManager();
      await driveRow.getByRole("button").press("Escape");
      await expect(plugins).toBeFocused();
    }
    if (screenshots) await page.screenshot({ path: `tmp/plugin-stage1/settings-${width}.png` });
  }
  const cliSettings = pluginFixture.cli(["plugins", "settings", "fixture.drive", "--file", pluginFixture.otherJobInput]);
  expect(cliSettings.plugins.find(p => p.id === "fixture.drive").status.message).toBe("CLI connection");
  await pickDrive();
  await expect(page.getByLabel("Connection label", { exact: true })).toBeEnabled();
  // The open list shows the CLI change on its next refresh; typing before that joins both values.
  await expect(page.getByLabel("Connection label", { exact: true })).toHaveValue("CLI connection");
  await page.getByLabel("Connection label", { exact: true }).fill("UI connection");
  await page.getByLabel("Connection label", { exact: true }).press("Tab");
  await expect.poll(() => pluginFixture.cli(["plugins", "list"]).plugins.find(p => p.id === "fixture.drive")?.status?.message).toBe("UI connection");
  if (registered.secrets.supported) {
    await expectSecretState("Not configured");
    await secretInput.fill("enabled-isolated-secret");
    await saveSecret();
    await expectSecretState("Configured");
    let live = pluginFixture.cli(["plugins", "list"]).plugins.find(p => p.id === "fixture.drive");
    expect(live.status.message).toBe("Secret applied");
    expect(JSON.stringify(live)).not.toContain("enabled-isolated-secret");
    pluginFixture.cli(["plugins", "secret-delete", "fixture.drive", "pat"]);
    live = pluginFixture.cli(["plugins", "list"]).plugins.find(p => p.id === "fixture.drive");
    expect(live.running).toBe(true);
    expect(live.status.message).toBe("UI connection");
  }
  await closeManager();
  await expect(driveDetail).not.toBeVisible();
  await expect(page.locator("#panel-plugins")).not.toBeVisible();
  await openDocument(page, pluginFixture.document);
  const beforeDisable = await page.locator(".tiptap").first().innerText();
  await pickDrive();
  await expect(page.getByRole("switch", { name: "Enable Drive fixture", exact: true })).toBeChecked();
  // A stale completed GET must not undo a later disable mutation.
  let release, held = false;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route("**/api/plugins", async route => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch({ headers: { ...route.request().headers(), Connection: "close" } });
    held = true;
    await gate;
    await route.fulfill({ response });
  });
  await page.evaluate(() => window.dispatchEvent(new Event("plugins-changed")));
  await expect.poll(() => held).toBe(true);
  await page.getByRole("switch", { name: "Enable Drive fixture", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Enable Drive fixture", exact: true })).not.toBeChecked();
  expect(pluginFixture.cli(["plugins", "list"]).plugins.find(p => p.id === "fixture.drive").running).toBe(false);
  const delivered = page.waitForResponse(r => r.url().endsWith("/api/plugins") && r.request().method() === "GET");
  release(); await (await delivered).finished();
  await page.unrouteAll({ behavior: "wait" });
  // The existing open-screen revision observer unmounts disabled code.
  await expect(observer.getByText('Updated runtime fixture', { exact: true })).not.toBeVisible();
  await returnToObserver();
  await expect(observer.getByTestId('activity-bar').getByRole('button', { name: 'Drive fixture', exact: true })).toHaveCount(0);
  await page.bringToFront();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.getByRole("switch", { name: "Enable Drive fixture", exact: true })).not.toBeChecked();
  // Alter the installed snapshot, leaving the registered source untouched.
  const pluginList = page.locator(".plugin-list");
  const damaged = page.getByRole("article", { name: "fixture.drive", exact: true });
  const details = damaged.getByRole("button", { name: "Plugin status details", exact: true });
  const reinstall = damaged.getByRole("button", { name: "Reinstall", exact: true });
  const capture = name => page.screenshot({ path: `tmp/plugin-error-row-1909/${name}.png`, mask: [page.locator(".activity-bar-status, .document-path, .sidebar-folder-name, .document-start-folder-path, .document-tab-name")] });
  await page.setViewportSize({ width: 1440, height: 900 });
  await waitForExplorerLayout(page);
  await openManager();
  await expect(sidebar).toBeVisible();

  pluginFixture.changeInstalledCopy();
  const enableFailed = responseFor("enable");
  await toggle.click();
  const rejectedEnable = await enableFailed;
  expect(rejectedEnable.status()).toBe(400);
  expect((await rejectedEnable.json()).artifactChanged).toBe(true);
  await expect(damaged.getByText(/Local folder$/)).toBeVisible();
  await expect(damaged.getByText("No version", { exact: true })).toHaveCount(0);
  await expect(damaged.getByRole("status")).toHaveText("Plugin error");
  await expect(damaged.getByRole("switch")).not.toBeChecked();
  await expect(pluginList.getByRole("alert")).toHaveCount(0);
  const hint = "The installed files differ from when the plugin was installed. Reinstall to restore it from its source.";
  await expect(details).toHaveAccessibleDescription(hint);
  await reinstall.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(details).toBeFocused();
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText(hint);
  if (screenshots) await capture("after-1440-light");

  // A successful retry clears the list-wide failure from the notification center.
  const checkUpdates = pluginList.getByRole("button", { name: "Check for updates", exact: true });
  const listFailure = "Fixture update check failed.";
  await page.route("**/api/plugins", route => route.request().postDataJSON()?.action === "check-updates"
    ? route.fulfill({ status: 400, json: { error: listFailure } }) : route.continue());
  await checkUpdates.click();
  const failureCard = page.locator(".shell-notifications").getByRole("listitem").filter({ hasText: listFailure });
  await expect(failureCard).toBeVisible();
  await expect(pluginList.getByRole("alert")).toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });
  const retry = page.waitForResponse(response => response.url().endsWith("/api/plugins") &&
    response.request().method() === "POST" && response.request().postDataJSON()?.action === "check-updates");
  await checkUpdates.click();
  expect((await retry).ok()).toBe(true);
  await expect(failureCard).toHaveCount(0);
  await expect(checkUpdates).toBeEnabled();

  if (screenshots) {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await capture("after-1920-light");
    await page.evaluate(() => { localStorage.setItem("litzio.uiLanguage", "ko"); localStorage.setItem("litzio.theme", "dark"); });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();
    await page.getByRole("button", { name: "플러그인", exact: true }).click();
    await sidebar.getByRole("button", { name: "fixture.drive" }).click();
    const reinstallKo = page.getByRole("article", { name: "fixture.drive", exact: true }).getByRole("button", { name: "다시 설치", exact: true });
    await expect(reinstallKo).toBeVisible();
    await capture("after-1440-dark-ko");
    await page.setViewportSize({ width: 640, height: 900 });
    await capture("after-640-dark-ko");
    await reinstallKo.focus();
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByText("설치된 파일이 설치할 때와 다릅니다. 다시 설치하면 출처에서 새로 받아 복구합니다.", { exact: true })).toBeVisible();
    await page.evaluate(() => { localStorage.setItem("litzio.uiLanguage", "en"); localStorage.setItem("litzio.theme", "light"); });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();
    await openManager();
    await sidebar.getByRole("button", { name: "fixture.drive" }).click();
  }

  await page.route("**/api/plugins", route => route.request().postDataJSON()?.action === "reload"
    ? route.fulfill({ status: 400, json: { error: "Fixture reinstall failed." } }) : route.continue());
  await reinstall.click();
  await expect(details).toHaveAccessibleDescription("Fixture reinstall failed.");
  await expect(pluginList.getByRole("alert")).toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });

  let releaseReinstall;
  const reinstallGate = new Promise(resolve => { releaseReinstall = resolve; });
  await page.route("**/api/plugins", async route => {
    if (route.request().postDataJSON()?.action === "reload") await reinstallGate;
    await route.continue();
  });
  try {
    const reinstalled = responseFor("reload");
    await reinstall.click();
    await expect(damaged.getByRole("button", { name: "Reinstalling…", exact: true })).toBeDisabled();
    if (screenshots) await capture("reinstalling-1440-light");
    releaseReinstall();
    expect((await (await reinstalled).json()).receipt.operation).toBe("plugins.reload");
    const recovered = page.getByRole("article", { name: "Drive fixture", exact: true });
    await expect(recovered.getByRole("button", { name: "Open", exact: true })).toBeVisible();
    await expect(recovered.getByText(/^Version 1\.2\.3 · Local folder/)).toBeVisible();
    await expect(reinstall).toHaveCount(0);
    if (screenshots) await capture("reinstalled-1440-light");
    await toggle.click();
    await expect(toggle).not.toBeChecked();
  } finally {
    releaseReinstall();
    await page.unrouteAll({ behavior: "wait" });
  }
  await closeManager();
  await expect.poll(() => page.locator(".tiptap").first().innerText()).toBe(beforeDisable);
  await showExplorer();
  await expect(page.locator(".sidebar-folder-name")).toHaveText("fixture");
  await openManager();
  await pickDrive();
  // A final count alone could miss a duplicate notice while the detail changes.
  await page.evaluate(() => {
    window.pluginNoticeMaximum = 0;
    window.pluginNoticeObserver = new MutationObserver(() => {
      const count = [...document.querySelectorAll('[role="alert"]')].filter(node => node.textContent === "The selected plugin is no longer available.").length;
      window.pluginNoticeMaximum = Math.max(window.pluginNoticeMaximum, count);
    });
    window.pluginNoticeObserver.observe(document.body, { childList: true, characterData: true, subtree: true });
  });
  pluginFixture.cli(["plugins", "enable", "fixture.drive"]);
  await returnToObserver();
  await observer.getByTestId('activity-bar').getByRole('button', { name: 'Drive fixture', exact: true }).click();
  await expect(observer.getByText('Updated runtime fixture', { exact: true })).toBeVisible();
  await page.bringToFront();
  const stored = pluginFixture.cli(["plugins", "storage-show", "fixture.drive"]);
  expect(stored.id).toBe("fixture.drive");
  expect(stored.storage).toEqual({ view: "Saved on close" });
  pluginFixture.cli(["plugins", "unregister", "fixture.drive"]);
  expect(pluginFixture.cli(["plugins", "storage-show", "fixture.drive"]).storage).toEqual({});
  expect(pluginFixture.cli(["plugins", "storage-clear", "fixture.drive"]).receipt.outcome).toBe("success");
  await expect(observer.getByText('Updated runtime fixture', { exact: true })).not.toBeVisible();
  await returnToObserver();
  await expect(observer.getByTestId('activity-bar').getByRole('button', { name: 'Drive fixture', exact: true })).toHaveCount(0);
  await page.bringToFront();
  expect(pluginFixture.cli(["plugins", "list"]).plugins.some(p => p.id === "fixture.drive")).toBe(false);
  await page.evaluate(() => window.dispatchEvent(new Event("plugins-changed")));
  await expect(driveDetail).not.toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "The selected plugin is no longer available." })).toBeVisible();
  expect(await page.evaluate(() => { window.pluginNoticeObserver.disconnect(); return window.pluginNoticeMaximum; }), "Changing the detail must not duplicate the selected-plugin notice").toBe(1);
  // The returned activation kind supplies the tooltip, including after the switch fails.
  const startup = { id: "fixture.startup", name: "Fixture plugin", version: "1.0.0", source: { kind: "local" }, trusted: true, enabled: true, running: false, activation: "loading" };
  const secretStoreError = "Windows secret store unavailable";
  const startupScreen = { plugin: startup.id, id: "main", title: "Fixture screen", icon: "file", primary: true, entry: "screen.jsx" };
  const restartActions = [];
  let restarting = true;
  await page.route("**/api/plugin-screens", route => {
    const screen = startup.activation ? { ...startupScreen, activation: startup.activation }
      : startup.running ? { ...startupScreen, codeRevision: "ready", ...(route.request().postDataJSON()?.screenCode === false ? {} : {
        code: 'export default React => () => React.createElement("p", null, "Fixture screen ready")',
      }) } : undefined;
    return route.fulfill({ json: { screens: screen ? [screen] : [] } });
  });
  let enableFailure = { kind: "processExit", message: "Plugin request failed" };
  await page.route("**/api/plugins", route => {
    const action = route.request().postDataJSON()?.action;
    if (action === "disable") {
      startup.enabled = false;
      delete startup.activation;
      if (restarting) restartActions.push("disable");
    }
    if (action === "enable") {
      if (restarting) {
        restartActions.push("enable");
        Object.assign(startup, { enabled: true, running: true });
        return route.fulfill({ json: { plugins: [startup] } });
      }
      Object.assign(startup, { activationFailure: enableFailure.kind, error: `Error: ${enableFailure.message}` });
      return route.fulfill({ status: 400, json: { error: enableFailure.message } });
    }
    if (route.request().method() === "GET" || action === "disable") return route.fulfill({ json: { plugins: [startup] } });
    return route.continue();
  });
  await page.reload();
  await openManager();
  await sidebar.getByRole("button", { name: "Fixture plugin", exact: true }).click();
  const startupRow = page.getByRole("article", { name: "Fixture plugin", exact: true });
  const startupDetails = startupRow.getByRole("button", { name: "Plugin status details", exact: true });
  const startupToggle = startupRow.getByRole("switch");
  const startupEntry = page.getByTestId("activity-bar").getByRole("button", { name: "Fixture screen", exact: true });
  const startupStatus = startupRow.getByRole("status");
  const captureLoading = async name => {
    if (screenshots) await page.screenshot({
      path: `tmp/plugin-startup-1918/${name}.png`,
      mask: [page.locator(".activity-bar-status, .document-path, .sidebar-folder-name, .document-start-folder-path"),
        page.locator(".document-tab-name").filter({ hasNotText: /^(Fixture screen|Settings|설정|a\.md)$/ })],
      maskColor: "#7d8795",
    });
  };
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(startupStatus).toHaveText("Loading");
  await expect(startupRow.getByRole("button", { name: "Restart" })).toHaveCount(0);
  await captureLoading("loading-1440-light");
  await closeManager();
  await expect(startupEntry).toHaveAccessibleDescription("Loading");
  await startupEntry.hover();
  await expect(page.getByText("Fixture screen · Loading", { exact: true })).toBeVisible();
  await captureLoading("activity-1440-light");
  await startupEntry.click();
  const workspace = page.getByTestId("view-workspace");
  await expect(workspace.getByRole("status")).toHaveText("Loading");
  await captureLoading("screen-1440-light");
  delete startup.activation;
  startup.running = true;
  await expect(workspace.getByText("Fixture screen ready", { exact: true })).toBeVisible();
  await expect(startupEntry).not.toHaveAccessibleDescription("Loading");
  startup.running = false;
  startup.activation = "slow";
  await openManager();
  await sidebar.getByRole("button", { name: "Fixture plugin", exact: true }).click();
  await expect(startupStatus).toHaveText("Not responding");
  await expect(startupDetails).toHaveAccessibleDescription("The plugin is taking longer than expected. You can wait or restart it.");
  await captureLoading("slow-1440-light");
  await startupRow.getByRole("button", { name: "Restart", exact: true }).click();
  await expect(startupRow.getByRole("button", { name: "Open", exact: true })).toBeVisible();
  expect(restartActions).toEqual(["disable", "enable"]);
  await closeManager();
  await startupEntry.click();
  await expect(workspace.getByText("Fixture screen ready", { exact: true })).toBeVisible();
  await openManager();
  await sidebar.getByRole("button", { name: "Fixture plugin", exact: true }).click();
  restarting = false;
  Object.assign(startup, { running: false, activationFailure: "processExit", error: "Plugin activation failed" });
  await page.evaluate(() => window.dispatchEvent(new Event("plugins-changed")));
  const exitHint = "The plugin process exited before it was ready. Turn it off and back on.";
  await expect(startupRow.getByRole("status")).toHaveText("Plugin error");
  await expect(startupToggle).toBeChecked();
  await startupDetails.hover();
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText(exitHint);
  await startupToggle.click();
  await expect(startupToggle).not.toBeChecked();
  const manualEnable = responseFor("enable");
  await startupToggle.click();
  expect((await manualEnable).status()).toBe(400);
  await expect(startupDetails).toHaveAccessibleDescription(exitHint);
  await startupToggle.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(startupDetails).toBeFocused();
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText(exitHint);

  enableFailure = { kind: "other", message: secretStoreError };
  const rejectedByStore = responseFor("enable");
  await startupToggle.click();
  expect((await rejectedByStore).status()).toBe(400);
  await expect(startupDetails).toHaveAccessibleDescription(secretStoreError);
  await startupDetails.hover();
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText(secretStoreError);

  // The Host's list still carries the reason after the action's local row state is gone.
  await page.reload();
  await openManager();
  await sidebar.getByRole("button", { name: "Fixture plugin", exact: true }).click();
  await expect(startupDetails).toHaveAccessibleDescription(`Error: ${secretStoreError}`);
  Object.assign(startup, { enabled: true, activationFailure: "other", activationFailedAtStartup: true, error: "Plugin activation failed" });
  await page.evaluate(() => window.dispatchEvent(new Event("plugins-changed")));
  await expect(startupDetails).toHaveAccessibleDescription("Could not turn on the plugin. Turn it off and back on.");

  if (screenshots) {
    delete startup.activationFailedAtStartup;
    Object.assign(startup, { enabled: true, activation: "slow", activationFailure: undefined, error: undefined });
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const theme of ["dark"]) {
      await page.evaluate(theme => { localStorage.setItem("litzio.uiLanguage", "ko"); localStorage.setItem("litzio.theme", theme); }, theme);
      await page.reload();
      await page.getByRole("button", { name: "플러그인", exact: true }).click();
      await sidebar.getByRole("button", { name: "Fixture plugin", exact: true }).click();
      await startupRow.getByRole("button", { name: "플러그인 상태 자세히", exact: true }).hover();
      await expect(startupRow.getByRole("status")).toHaveText("응답이 늦음");
      await captureLoading(`slow-1440-${theme}-ko`);
    }
  }
  await page.unrouteAll({ behavior: "wait" });
  await closeManager();
  return { alignment };
  } finally { await observer.close(); }
}
