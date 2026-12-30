async (page, { closeSettingsDialog, clickAndWaitForPageClose, expect, pluginFixture, openFolderPicker, screenshots }) => {
  // #2737: the icon names every SDK knows are drawn without reading the rest of Lucide.
  const iconLibrary = [];
  page.on("request", request => { if (request.url().includes("lucide-shapes")) iconLibrary.push(request.url()); });
  const origin = await page.evaluate(() => location.origin);
  const headers = { Connection: "close", Origin: origin };
  const install = await page.request.post(`${origin}/api/plugins`, { headers, data: { action: "install", directory: pluginFixture.directory } });
  expect(install.ok()).toBe(true);
  const installed = await install.json();
  expect(installed.receipt.outcome).toBe("success");
  const catalog = await page.request.post(`${origin}/api/plugin-screens`, { headers, data: { action: "screens", screenCode: false } });
  expect((await catalog.json()).screens.filter(screen => screen.plugin === "fixture.circuit").map(screen => [screen.id, screen.primary]))
    .toEqual([["main", true], ["waveform", false]]);
  await page.reload();
  await page.setViewportSize({ width: 1440, height: 900 });

  const bar = page.getByTestId("activity-bar");
  const tab = name => page.getByRole("tab", { name, exact: true });
  const openWaveform = page.getByRole("button", { name: "파형 열기", exact: true });
  const openMissingWaveform = page.getByRole("button", { name: "파형이 없으면 열기", exact: true });
  const openWaveformKeepingFocus = target => target.getByRole("button", { name: "회로에 초점을 두고 파형 열기", exact: true });
  const openResult = target => target.getByTestId("conditional-open-result");
  const run = page.getByRole("button", { name: "시뮬레이션 실행", exact: true });
  const box = async locator => (await locator.boundingBox()).x;

  if (screenshots) {
    await bar.locator("[data-open-settings]").click();
    await page.getByTestId("ui-language").selectOption("ko");
    await page.getByTestId("theme").selectOption("light");
    await closeSettingsDialog(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "ko");
  }

  await bar.getByRole("button", { name: "회로", exact: true }).click();
  await expect(bar.getByRole("button", { name: "파형", exact: true })).toHaveCount(0);
  if (screenshots) {
    await page.keyboard.press("Control+/");
    await page.getByRole("combobox").fill(">fixture.circuit");
    await expect(page.getByRole("option")).toHaveCount(2);
    for (const theme of ["light", "dark"]) {
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      await page.screenshot({ path: `tmp/plugin-screen-commands-1440-${theme}.png` });
    }
    await page.evaluate(() => document.documentElement.dataset.theme = "light");
    await page.keyboard.press("Escape");
  }
  const screenCommands = { ko: ["회로: 열기", "회로: 파형 열기"], en: ["회로: Open", "회로: Open 파형"] };
  // The last language is the one the rest of the scenario uses.
  for (const language of screenshots ? ["en", "ko"] : ["ko", "en"]) {
    await bar.locator("[data-open-settings]").click();
    await page.getByTestId("ui-language").selectOption(language);
    await closeSettingsDialog(page);
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    const [main, waveform] = screenCommands[language];
    await page.keyboard.press("Control+/");
    for (const [query, names] of [["회로", [main, waveform]], ["파형", [waveform]], ["fixture.circuit", [main, waveform]]]) {
      await page.getByRole("combobox").fill(">" + query);
      await expect(page.getByRole("option")).toHaveCount(names.length);
      for (const name of names) await expect(page.getByRole("option", { name, exact: true })).toBeVisible();
    }
    await page.keyboard.press("Escape");
  }
  if (screenshots) {
    await expect(openWaveform).toBeVisible();
    await page.mouse.move(0, 0);
    await page.screenshot({ path: "tmp/plugin-multi-screens-1440-before.png" });
  }
  await openWaveform.click();
  await expect(page.getByText("측정값 없음", { exact: true })).toBeVisible();
  expect(await box(tab("파형"))).toBeGreaterThan(await box(tab("회로")));
  // Both mounted tabs must share the window's visibility refresh.
  const reads = [];
  const record = request => {
    if (request.url() === origin + "/api/plugin-screens" && request.postDataJSON().screenCode === false)
      reads.push(request);
  };
  page.on("request", record);
  const refreshed = page.waitForResponse(response => response.url() === origin + "/api/plugin-screens"
    && reads.includes(response.request()) && response.request().postDataJSON().openWindow);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await refreshed;
  page.off("request", record);
  expect(reads.length).toBe(reads.filter(read => read.postDataJSON().openWindow).length);
  await run.click();
  await expect(page.getByText("5 V", { exact: true })).toBeVisible();
  await openWaveform.click();
  await expect(tab("파형")).toHaveAttribute("aria-selected", "true");
  expect(await box(tab("파형"))).toBeGreaterThan(await box(tab("회로")));

  await tab("회로").click();
  await page.keyboard.press("Control+/");
  await page.getByRole("combobox").fill(">fixture.circuit");
  await page.getByRole("option", { name: screenCommands[screenshots ? "ko" : "en"][1], exact: true }).click();
  await expect(page.getByRole("tabpanel", { name: "파형" })).toHaveAttribute("data-active", "true");
  await expect(run).toBeVisible();

  if (screenshots) {
    await page.mouse.move(0, 0);
    for (const [width, height, theme] of [[1440, 900, "light"], [1440, 900, "dark"], [1920, 1080, "light"]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      await page.screenshot({path: `tmp/plugin-multi-screens-${width}-${theme}.png`});
    }
  }

  const moveWaveformToOtherGroup = async waveform => {
    await waveform.click({ button: "right" });
    await page.getByRole("menuitem", { name: screenshots ? "다른 그룹으로 이동" : "Move to other group", exact: true }).click();
  };
  const groupWith = activeTab => page.getByRole("tablist").filter({ has: activeTab });
  await moveWaveformToOtherGroup(tab("파형"));
  await tab("회로").click();
  await openMissingWaveform.press("Enter");
  await expect(page.getByTestId("conditional-open-result")).toHaveText("true");
  await expect(tab("회로")).toHaveAttribute("aria-selected", "true");
  await expect(groupWith(tab("회로")).getByRole("tab", { name: "파형", exact: true })).toHaveAttribute("aria-selected", "false");
  await expect(openMissingWaveform).toBeFocused();

  await openWaveformKeepingFocus(page).press("Enter");
  await expect(openWaveformKeepingFocus(page)).toBeFocused();
  await expect(tab("회로")).toHaveAttribute("aria-selected", "true");

  await tab("파형").locator("..").locator(".document-tab-close").click();
  await expect(tab("파형")).toHaveCount(0);
  await run.click();
  await expect(page.getByText("실행 2회 완료", { exact: true })).toBeVisible();

  await openWaveformKeepingFocus(page).press("Enter");
  await expect(openResult(page)).toHaveText("true");
  const waveformFilter = page.getByRole("textbox", { name: "Filter waveforms", exact: true });
  await expect(waveformFilter).toBeVisible();
  await expect(page.getByText("10 V", { exact: true })).toBeVisible();
  await expect(groupWith(tab("회로")).getByRole("tab", { name: "파형", exact: true })).toHaveCount(0);
  await expect(tab("파형")).toHaveAttribute("aria-selected", "true");
  await expect(tab("회로")).toHaveAttribute("aria-selected", "true");
  await expect(openWaveformKeepingFocus(page)).toBeFocused();
  await expect(page.getByRole("tabpanel", { name: "회로", exact: true })).toHaveAttribute("data-active", "true");

  const waveformPanel = page.getByRole("tabpanel", { name: "파형", exact: true });
  await page.keyboard.press("Tab");
  await expect(run).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(waveformPanel.getByRole("button", { name: "회로 열기", exact: true })).toBeFocused();
  await expect(waveformPanel).toHaveAttribute("data-active", "true");
  await openWaveformKeepingFocus(page).press("Enter");
  await expect(openWaveformKeepingFocus(page)).toBeFocused();
  await waveformFilter.click();
  await expect(waveformFilter).toBeFocused();
  await expect(waveformPanel).toHaveAttribute("data-active", "true");
  await bar.getByRole("button", { name: /^(Workflows|업무 흐름)$/ }).click();
  await expect(tab("파형")).toHaveAttribute("aria-selected", "false");
  await openWaveformKeepingFocus(page).press("Enter");
  await expect(tab("파형")).toHaveAttribute("aria-selected", "true");
  await expect(tab("회로")).toHaveAttribute("aria-selected", "true");
  await expect(openWaveformKeepingFocus(page)).toBeFocused();
  await page.getByRole("button", { name: /^(Close Workflows|업무 흐름 닫기)$/ }).click();

  await tab("파형").locator("..").locator(".document-tab-close").click();
  await page.setViewportSize({ width: 640, height: 900 });
  await openWaveformKeepingFocus(page).click();
  await expect(openResult(page)).toHaveText("false");
  await expect(tab("파형")).toHaveCount(0);
  await expect(openWaveformKeepingFocus(page)).toBeFocused();
  await expect(tab("회로")).toHaveAttribute("aria-selected", "true");

  if (screenshots) {
    await page.evaluate(() => document.documentElement.dataset.theme = "dark");
    await openWaveform.click();
    await expect(page.getByText("10 V", { exact: true })).toBeVisible();
    await expect(run).toBeHidden();
    await page.mouse.move(0, 0);
    await page.screenshot({ path: "tmp/plugin-multi-screens-640-dark.png" });
    await tab("파형").locator("..").locator(".document-tab-close").click();
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await openFolderPicker(page, screenshots ? "ko" : "en");
  await page.getByTestId("folder-path").fill(pluginFixture.folder);
  await page.getByTestId("folder-open").click();
  await expect(page.getByRole("treeitem", { name: "a.md", exact: true })).toBeVisible();
  await bar.locator("[data-activity-id=explorer]").click();
  await bar.getByRole("button", { name: "회로", exact: true }).click();
  const childTab = name => child.getByRole("tab", { name, exact: true });
  const detach = async (name = "파형") => {
    await tab(name).click({ button: "right" });
    const popup = page.waitForEvent("popup");
    await page.getByRole("menuitem", { name: screenshots ? "새 창으로 옮기기" : "Move to new window", exact: true }).click();
    return popup;
  };
  await openWaveform.click();
  const anotherMain = await page.context().newPage();
  await anotherMain.goto(origin);
  await anotherMain.getByTestId("activity-bar").getByRole("button", { name: "회로", exact: true }).click();
  const anotherOpenWaveform = anotherMain.getByRole("button", { name: "파형 열기", exact: true });
  await expect(anotherOpenWaveform).toBeVisible();
  const child = await detach();
  await expect(tab("파형")).toHaveCount(0);
  await expect(childTab("파형")).toBeVisible();
  await expect(child.getByRole("tab")).toHaveCount(1);
  await expect(child.getByTestId("activity-bar")).toHaveCount(0);
  await expect(child.getByText("10 V", { exact: true })).toBeVisible();
  await run.click();
  await expect(child.getByText("15 V", { exact: true })).toBeVisible();
  await child.evaluate(() => { window.focus = () => { document.body.dataset.focusRequested = "true"; }; });
  await openMissingWaveform.press("Enter");
  await expect(openMissingWaveform).toBeFocused();
  await expect(child.locator("body")).not.toHaveAttribute("data-focus-requested", "true");
  await openWaveform.click();
  await expect(child.locator("body")).toHaveAttribute("data-focus-requested", "true");
  await expect(tab("파형")).toHaveCount(0);
  await child.evaluate(() => { delete document.body.dataset.focusRequested; });
  await anotherOpenWaveform.click();
  await expect(child.locator("body")).toHaveAttribute("data-focus-requested", "true");
  await expect(anotherMain.getByRole("tab", { name: "파형", exact: true })).toHaveCount(0);
  await anotherMain.close();

  if (screenshots) {
    await child.setViewportSize({ width: 1440, height: 900 });
    for (const [windowPage, name] of [[page, "main"], [child, "detached"]]) {
      await expect(windowPage.locator("html")).toHaveAttribute("lang", "ko");
      await windowPage.mouse.move(1000, 400);
      for (const theme of ["light", "dark"]) {
        await windowPage.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
        await windowPage.screenshot({ path: `tmp/plugin-windows-${name}-1440-${theme}.png` });
      }
    }
  }

  await page.evaluate(() => {
    const focus = window.focus.bind(window);
    window.focus = () => {
      document.body.dataset.focusRequested = "true";
      focus();
    };
  });
  const childOpenMissingCircuit = child.getByRole("button", { name: "회로가 없으면 열기", exact: true });
  await childOpenMissingCircuit.press("Enter");
  await expect(childOpenMissingCircuit).toBeFocused();
  await expect(page.locator("body")).not.toHaveAttribute("data-focus-requested", "true");
  await tab("회로").locator("..").locator(".document-tab-close").click();
  await childOpenMissingCircuit.press("Enter");
  await expect(tab("회로")).toBeVisible();
  await expect(page.locator("body")).toHaveAttribute("data-focus-requested", "true");
  await expect(childTab("회로")).toHaveCount(0);
  await child.getByRole("button", { name: "시험 문서 열기", exact: true }).click();
  await expect(tab("a.md")).toBeVisible();
  await expect(childTab("a.md")).toHaveCount(0);
  const setPlugin = async action => {
    const response = await page.request.post(`${origin}/api/plugins`, { headers, data: { action, id: "fixture.circuit" } });
    expect(response.ok()).toBe(true);
    expect((await response.json()).receipt.outcome).toBe("success");
  };
  await setPlugin("disable");
  await expect(child.getByTestId("view-workspace").getByText(screenshots ? "사용 불가" : "Unavailable", { exact: true })).toBeVisible();
  await setPlugin("enable");
  await expect(child.getByText("15 V", { exact: true })).toBeVisible();
  await childTab("파형").click({ button: "right" });
  await clickAndWaitForPageClose(child.getByRole("menuitem", { name: screenshots ? "주 창으로 돌려보내기" : "Return to main window", exact: true }));
  await expect(tab("파형")).toBeVisible();
  expect(child.isClosed()).toBe(true);
  await expect(page.getByText("15 V", { exact: true })).toBeVisible();

  const detachedCircuit = await detach("회로");
  const detachedOpenMissingWaveform = detachedCircuit.getByRole("button", { name: "파형이 없으면 열기", exact: true });
  const detachedResult = detachedCircuit.getByTestId("conditional-open-result");
  await expect(detachedOpenMissingWaveform).toBeVisible();
  await tab("파형").locator("..").locator(".document-tab-close").click();
  await tab("a.md").click();
  await page.evaluate(() => { delete document.body.dataset.focusRequested; });
  await detachedCircuit.bringToFront();
  await openWaveformKeepingFocus(detachedCircuit).press("Enter");
  await expect(detachedResult).toHaveText("true");
  await expect(tab("파형")).toBeVisible();
  await expect(waveformFilter).toBeVisible();
  await expect(groupWith(tab("a.md")).getByRole("tab", { name: "파형", exact: true })).toHaveCount(0);
  await expect(tab("a.md")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel", { name: "a.md", exact: true })).toHaveAttribute("data-active", "true");
  await expect(openWaveformKeepingFocus(detachedCircuit)).toBeFocused();
  await expect.poll(() => detachedCircuit.evaluate(() => document.hasFocus())).toBe(true);
  await expect(page.locator("body")).not.toHaveAttribute("data-focus-requested", "true");

  await tab("a.md").click();
  await page.locator('[data-document-tab][data-active=true] .document-editor p').first().click();
  await page.keyboard.type(" Unsaved circuit note.");
  await page.getByRole("tab", { name: /^a\.md(?:,|$)/ }).locator("..").locator(".document-tab-close").click();
  const saveChanges = page.getByRole("dialog", { name: screenshots ? "“a.md”의 변경 사항을 저장할까요?" : "Save changes to “a.md”?", exact: true });
  await expect(saveChanges).toBeVisible();
  await detachedOpenMissingWaveform.press("Enter");
  await expect(detachedResult).toHaveText("true");
  await expect(detachedOpenMissingWaveform).toBeFocused();
  await expect(saveChanges).toBeVisible();
  await saveChanges.getByRole("button", { name: screenshots ? "저장 안 함" : "Don't save", exact: true }).click();
  await tab("파형").waitFor();
  await detachedCircuit.getByRole("tab", { name: "회로", exact: true }).click({ button: "right" });
  await clickAndWaitForPageClose(detachedCircuit.getByRole("menuitem", { name: screenshots ? "주 창으로 돌려보내기" : "Return to main window", exact: true }));

  const onRestart = await detach();
  await expect(onRestart.getByRole("tab", { name: "파형", exact: true })).toBeVisible();
  const childClosed = onRestart.waitForEvent("close");
  await page.reload();
  await childClosed;
  await expect(tab("파형")).toBeVisible();

  await tab("파형").locator("..").locator(".document-tab-close").click();
  if (await tab("a.md").count()) await tab("a.md").locator("..").locator(".document-tab-close").click();
  const circuit = name => page.getByRole("treeitem", { name, exact: true });
  const panel = name => page.getByRole("tabpanel", { name, exact: true });
  if (!await circuit("pfc.sim.circuit").isVisible()) await bar.locator("[data-activity-id=explorer]").click();
  const waveformFile = page.getByTestId("waveform-file");
  const trace = circuit("sample.trace");
  const tracePath = await trace.getAttribute("data-path");
  const traceTab = tab("파형 · sample.trace");
  await trace.click();
  await expect(traceTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect(waveformFile).toHaveAttribute("data-action", "open-trace");
  await expect(waveformFile).toHaveAttribute("data-entry-path", tracePath);
  await expect(waveformFile).toHaveAttribute("data-revision-path", tracePath);
  const traceRequest = await waveformFile.getAttribute("data-request");
  await trace.press("Enter");
  await expect(waveformFile).not.toHaveAttribute("data-request", traceRequest);
  await expect(page.getByRole("tab")).toHaveCount(1);
  if (screenshots) {
    await page.evaluate(() => document.documentElement.dataset.theme = "light");
    await page.mouse.move(1000, 400);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: "tmp/plugin-file-action-screen-1440-light.png", animations: "disabled",
      mask: [bar.locator(".activity-bar-status")], maskColor: await bar.evaluate(node => getComputedStyle(node).backgroundColor) });
  }
  await traceTab.locator("..").locator(".document-tab-close").click();
  await expect(traceTab).toHaveCount(0);
  expect(pluginFixture.cli(["open", tracePath]).status).toBe("queued");
  await expect(traceTab).toHaveAttribute("aria-selected", "true");
  await expect(waveformFile).toHaveAttribute("data-action", "open-trace");
  await traceTab.locator("..").locator(".document-tab-close").click();

  for (const name of ["pfc.sim.circuit", "llc.circuit"]) {
    await circuit(name).click();
    await expect(tab(name)).toHaveAttribute("aria-selected", "true");
    await panel(name).getByRole("button", { name: "시뮬레이션 실행", exact: true }).click();
    await expect(panel(name).getByText("실행 1회 완료", { exact: true })).toBeVisible();
    await panel(name).getByRole("button", { name: "파형 열기", exact: true }).click();
    await expect(tab(`파형 · ${name}`)).toHaveAttribute("aria-selected", "true");
    await expect(panel(`파형 · ${name}`).getByTestId("waveform-file")).toHaveAttribute("data-action", "");
    await tab(name).click();
  }
  await tab("pfc.sim.circuit").click();
  await panel("pfc.sim.circuit").getByRole("button", { name: "파형 열기", exact: true }).click();
  await expect(panel("파형 · pfc.sim.circuit")).toHaveAttribute("data-active", "true");
  await expect(tab("파형 · pfc.sim.circuit")).toHaveCount(1);
  await expect(tab("파형 · llc.circuit")).toHaveCount(1);

  // A file action delivers a fresh selection to the already mounted file-specific screen.
  const pfcWaveform = page.getByRole("tabpanel", { name: "파형 · pfc.sim.circuit", exact: true, includeHidden: true }).getByTestId("waveform-file");
  const pfcInstance = await pfcWaveform.getAttribute("data-instance");
  const pfcRequest = await pfcWaveform.getAttribute("data-request");
  await circuit("pfc.sim.circuit").click({ button: "right" });
  await page.getByRole("menuitem", { name: "파형으로 열기", exact: true }).click();
  await expect(tab("파형 · pfc.sim.circuit")).toHaveCount(1);
  await expect(tab("파형 · pfc.sim.circuit")).toHaveAttribute("aria-selected", "true");
  await expect(pfcWaveform).toHaveAttribute("data-action", "open-waveform");
  await expect(pfcWaveform).not.toHaveAttribute("data-request", pfcRequest);
  await expect(pfcWaveform).toHaveAttribute("data-instance", pfcInstance);
  await expect(pfcWaveform).toHaveAttribute("data-entry-path", await circuit("pfc.sim.circuit").getAttribute("data-path"));

  if (screenshots) {
    await page.mouse.move(1000, 400);
    await page.evaluate(() => document.fonts.ready);
    for (const [width, height, theme] of [[1440, 900, "light"], [1440, 900, "dark"], [1920, 1080, "light"]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      await page.screenshot({ path: `tmp/plugin-file-tabs-2380-${width}-${theme}.png`, animations: "disabled",
        mask: [bar.locator(".activity-bar-status")], maskColor: await bar.evaluate(node => getComputedStyle(node).backgroundColor) });
    }
  }

  // Opening main from a waveform reuses the tab previously opened by the Explorer action.
  await page.getByRole("button", { name: "회로 열기", exact: true }).click();
  await expect(panel("pfc.sim.circuit")).toHaveAttribute("data-active", "true");
  await expect(tab("pfc.sim.circuit")).toHaveCount(1);
  await expect(tab("회로")).toHaveCount(0);
  await expect(panel("pfc.sim.circuit").getByText("실행 1회 완료", { exact: true })).toBeVisible();

  if (!screenshots) {
    const pfcCircuitTab = tab("pfc.sim.circuit");
    const pfcWaveformTab = tab("파형 · pfc.sim.circuit");
    const llcWaveformTab = tab("파형 · llc.circuit");
    const fileActionRequest = await pfcWaveform.getAttribute("data-request");
    await openMissingWaveform.press("Enter");
    await expect(openMissingWaveform).toBeFocused();
    await expect(pfcCircuitTab).toHaveAttribute("aria-selected", "true");
    await expect(pfcWaveformTab).toHaveAttribute("aria-selected", "true");

    await llcWaveformTab.click();
    await moveWaveformToOtherGroup(pfcWaveformTab);
    await pfcCircuitTab.click();
    await openMissingWaveform.press("Enter");
    await expect(openMissingWaveform).toBeFocused();
    await expect(pfcCircuitTab).toHaveAttribute("aria-selected", "true");
    await expect(groupWith(pfcCircuitTab).getByRole("tab", { name: "파형 · pfc.sim.circuit", exact: true })).toHaveAttribute("aria-selected", "false");
    await expect(llcWaveformTab).toHaveAttribute("aria-selected", "true");

    await page.keyboard.press("F11");
    await expect(bar).toBeHidden();
    await openMissingWaveform.press("Enter");
    await expect(openMissingWaveform).toBeFocused();
    await expect(panel("pfc.sim.circuit")).toBeVisible();
    await page.keyboard.press("F11");
    await expect(pfcWaveform).toHaveAttribute("data-request", fileActionRequest);
    await expect(pfcWaveform).toHaveAttribute("data-action", "open-waveform");

    await pfcWaveformTab.locator("..").locator(".document-tab-close").click();
    await expect(pfcWaveformTab).toHaveCount(0);
    await openMissingWaveform.press("Enter");
    await expect(groupWith(llcWaveformTab).getByRole("tab", { name: "파형 · pfc.sim.circuit", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(pfcCircuitTab).toHaveAttribute("aria-selected", "true");
    await expect(pfcWaveform).toHaveAttribute("data-action", "");
    await expect(pfcWaveform).not.toHaveAttribute("data-request", fileActionRequest);
  }

  await page.keyboard.press("Control+/");
  await page.getByRole("combobox").fill("파형 · llc.circuit");
  await page.getByRole("option", { name: /^파형 · llc\.circuit/ }).click();
  await tab("파형 · llc.circuit").click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: screenshots ? "다른 이름으로 저장…" : "Save as…", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");

  if (screenshots) {
    const menu = name => page.getByRole("menuitem", { name, exact: true });
    const dialog = page.getByRole("dialog");
    const fileContext = async (name, path) => {
      const contexts = [];
      for (const [tabName, testId] of [[name, "circuit-file"], [`파형 · ${name}`, "waveform-file"]]) {
        await tab(tabName).click();
        const props = panel(tabName).getByTestId(testId);
        await expect(props).toHaveAttribute("data-entry-path", path);
        await expect(props).toHaveAttribute("data-revision-path", path);
        await expect(props).toHaveAttribute("data-request", /^\d+$/);
        contexts.push({ request: await props.getAttribute("data-request"), instance: await props.getAttribute("data-instance") });
      }
      return contexts;
    };
    const originalPath = await circuit("llc.circuit").getAttribute("data-path");
    const beforeRename = await fileContext("llc.circuit", originalPath);
    await circuit("llc.circuit").click({ button: "right" });
    await menu("이름 변경…").click();
    await dialog.getByRole("textbox", { name: "파일 이름", exact: true }).fill("llc-adjusted");
    await dialog.getByRole("button", { name: "이름 변경", exact: true }).click();
    const renamed = circuit("llc-adjusted.circuit");
    await expect(renamed).toBeVisible();
    const renamedPath = await renamed.getAttribute("data-path");
    expect(renamedPath).not.toBe(originalPath);
    expect(await fileContext("llc-adjusted.circuit", renamedPath)).toEqual(beforeRename);

    const destination = circuit("unsaved-review");
    const folder = await destination.getAttribute("data-path");
    const separator = folder.includes("\\") ? "\\" : "/";
    await renamed.dragTo(destination);
    const movedPath = folder + separator + "llc-adjusted.circuit";
    expect(await fileContext("llc-adjusted.circuit", movedPath)).toEqual(beforeRename);
    if (await destination.getAttribute("aria-expanded") === "false") await destination.click();
    await expect(renamed).toHaveAttribute("data-path", movedPath);
    await circuit("llc-adjusted.circuit").click({ button: "right" });
    await menu("파일 삭제…").click();
    await dialog.getByRole("button", { name: /^(파일 삭제|휴지통으로 이동)$/ }).click();
    await expect(tab("파형 · llc-adjusted.circuit")).toHaveCount(0);
    await expect(tab("llc-adjusted.circuit")).toHaveCount(0);
    await expect(circuit("llc-adjusted.circuit")).toHaveCount(0);

    const request = await panel("파형 · pfc.sim.circuit").getByTestId("waveform-file").getAttribute("data-request");
    pluginFixture.editScreenForReload();
    await setPlugin("reload");
    await expect(panel("파형 · pfc.sim.circuit").getByText("출력 전압 (다시 읽음)", { exact: true })).toBeVisible();
    await expect(panel("파형 · pfc.sim.circuit").getByTestId("waveform-file")).toHaveAttribute("data-request", request);

    await tab("파형 · pfc.sim.circuit").click({ button: "right" });
    const popup = page.waitForEvent("popup");
    await page.getByRole("menuitem", { name: "새 창으로 옮기기", exact: true }).click();
    const detachedFile = await popup;
    await expect(detachedFile.getByTestId("waveform-file")).toHaveText("pfc.sim.circuit");
    await tab("pfc.sim.circuit").locator("..").locator(".document-tab-close").click();
    await expect(tab("pfc.sim.circuit")).toHaveCount(0);
    await detachedFile.getByRole("button", { name: "회로 열기", exact: true }).click();
    await expect(panel("pfc.sim.circuit")).toHaveAttribute("data-active", "true");
    await expect(tab("회로")).toHaveCount(0);
    const closed = detachedFile.waitForEvent("close");
    await page.reload();
    await closed;
    await expect(waveformFile).toHaveText("pfc.sim.circuit");
    await expect(waveformFile).toHaveAttribute("data-action", "open-waveform");
    await expect(tab("pfc.sim.circuit")).toHaveCount(0);
  }
  await setPlugin("unregister");
  expect(iconLibrary).toEqual([]);
}
