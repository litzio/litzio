async (page, { expect, openFolderPicker, screenshots, pluginFixture }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const initial = await (await page.request.get(page.url().split("/").slice(0, 3).join("/") + "/api/document")).json();
  const sep = initial.path.includes("\\") ? "\\" : "/";
  const folder = [...initial.path.split(sep).slice(0, -4), "tmp", "recordings"].join(sep);
  const tree = name => page.getByRole("treeitem", { name, exact: true });
  const button = name => page.getByRole("button", { name, exact: true });
  const capture = async name => {
    if (!screenshots) return;
    await page.mouse.move(1, 1);
    await page.evaluate(() => document.fonts.ready.then(() => {}));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.screenshot({ path: "tmp/reader-shots/" + name + ".png", animations: "disabled",
      style: "[data-brand-dark] + span { visibility: hidden }" });
  };
  await openFolderPicker(page);
  await page.getByTestId("folder-path").fill(folder);
  await page.getByTestId("folder-open").click();
  const origin = await page.evaluate(() => location.origin);
  const manage = async data => {
    const response = await page.request.post(origin + "/api/plugins", { headers: { Origin: origin }, data });
    expect((await response.json()).receipt.outcome).toBe("success");
  };
  await manage({ action: "install", directory: pluginFixture.directory });
  await manage({ action: "install", directory: pluginFixture.directory + "-second" });
  const option = name => page.getByRole("option", { name, exact: true });
  const gate = page.getByRole("checkbox", { name: "Gate" });
  const draw = async () => {
    await gate.check();
    for (const name of ["Gate", "Voltage"]) {
      await expect(page.getByRole("row", { name: new RegExp(name) }).getByRole("cell").last()).toHaveText(/\d/);
    }
  };
  try {
    await tree("Scope.wave").dblclick();
    await draw();
    await expect(button("Reading settings")).toHaveCount(0);
    await button("Presets").click();
    await page.getByLabel("Preset name", { exact: true }).fill("Both channels");
    await button("Save").click();
    await expect(page.getByLabel("Preset name", { exact: true })).toBeHidden();
    await gate.uncheck();
    await button("Presets").click();
    await page.getByText("Both channels", { exact: true }).click();
    await button("Apply").click();
    await expect(gate).toBeChecked();
    const restored = page.getByRole("row", { name: /Gate/ }).getByRole("cell");
    await expect(restored.first()).toHaveText("1");
    await expect(restored.last()).toHaveText("1");
    await expect(page.getByText("Power stage", { exact: true })).toBeVisible();
    await expect(page.getByText("Group 2", { exact: true })).toBeVisible();
    await capture("groups");
    await page.getByText("Power stage", { exact: true }).click();
    await page.getByRole("textbox", { name: "Search signals" }).fill("STAGE power");
    await expect(page.getByRole("checkbox", { name: "Voltage" })).toBeVisible();
    // Other scenarios in the same run share this test Host's preset store.
    await button("Presets").click();
    await button("Delete preset Both channels").click();
    await button("Delete").click();
    await expect(page.getByLabel("Preset name", { exact: true })).toBeHidden();
    await tree("Scope.wave").click({ button: "right" });
    await expect(page.getByRole("menuitem", { name: "Time series viewer" })).toBeVisible();
    await page.keyboard.press("Escape");
    await button("Close Scope.wave").click();
    if (screenshots) await page.evaluate(async () => (await import("/src/theme.ts")).applyTheme("dark"));
    await tree("Channel.shared").click();
    await expect(button("Waveforms · Recorder")).toBeVisible();
    await capture("readers");
    await button("Waveforms · Recorder").press("Enter");
    await expect(gate).toBeVisible();
    await button("Close Channel.shared").click();

    await tree("First.test.bin").click();
    await option("Standard.def").click();
    await page.keyboard.press("Enter");
    await expect(button("Standard.def")).toBeVisible();
    await draw();
    await button("Close First.test.bin").click();
    await page.getByTestId("folder").filter({ hasText: "recordings" }).getByRole("button", { name: "More actions", exact: true }).click();
    await page.getByRole("menuitem", { name: "Close folder", exact: true }).click();
    await expect(page.getByTestId("folder").filter({ hasText: "recordings" })).toHaveCount(0);
    await page.keyboard.press("Control+/");
    await page.getByRole("combobox", { name: "Search documents and commands" }).fill(">reopen closed tab");
    await page.getByRole("option", { name: "Reopen closed tab", exact: true }).click();
    await expect(page.getByText("Remembered file")).toBeVisible();
    await openFolderPicker(page);
    await page.getByTestId("folder-path").fill(folder + sep + "next");
    await page.getByTestId("folder-open").click();
    await tree("Next.test.bin").click();
    await expect(option("Standard.def")).toHaveAttribute("aria-selected", "true");
    await capture("definition");
    await page.getByTestId("folder-open").click();
    await expect(page.getByRole("tabpanel", { name: "Next.test.bin" })).toBeVisible();
    await button("Standard.def").click();
    await button("Change definition").click();
    await option("Extended.def").dblclick();
    await expect(button("Extended.def")).toBeVisible();
    await draw();
    await button("Extended.def").click();
    const deleted = page.waitForResponse(res => res.url().endsWith("/api/timeseries") && res.request().postDataJSON().mode === "delete");
    await button("Forget definition").click();
    expect((await deleted).ok()).toBeTruthy();
    await expect(button("Forget definition")).toBeDisabled();
    await page.keyboard.press("Escape");
    await gate.uncheck();
    await expect(page.getByRole("row", { name: /Voltage/ }).getByRole("cell").last()).toHaveText(/\d/);
    await button("Close Next.test.bin").click();
    await tree("Next.test.bin").click();
    await button("Up").click();
    await expect(option("Extended.def")).toHaveAttribute("aria-selected", "false");
    await page.keyboard.press("Escape");

    await button("Close First.test.bin").click();
    const recording = "Recording-" + "0123456789".repeat(8) + ".test.bin";
    await openFolderPicker(page);
    await page.getByTestId("folder-path").fill(folder);
    await page.getByTestId("folder-open").click();
    await tree(recording).click();
    const dialog = page.getByRole("dialog", { name: /Choose definition file/ });
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await option("Standard.def").dblclick();
    const search = page.getByRole("textbox", { name: "Search signals" });
    await expect(page.getByText("Group 200", { exact: true })).toBeVisible();
    await expect(search).toHaveValue("");
    const hidden = page.getByRole("checkbox", { name: "Hidden empty signals (198)" });
    await expect(hidden).toBeChecked();
    await expect(page.getByText("Group 3", { exact: true })).toHaveCount(0);
    // Groups keep their fold through selection, graph, filter, order and search changes.
    const first = page.getByRole("checkbox", { name: "Sensor 1", exact: true });
    const last = page.getByRole("checkbox", { name: "Sensor 200", exact: true });
    const lastGroup = page.getByText("Group 200", { exact: true });
    const kept = async () => {
      await expect(last).toBeVisible();
      await expect(first).toBeHidden();
    };
    await expect(first).toBeChecked();
    await expect(last).toBeHidden();
    await page.getByText("Auxiliary", { exact: true }).click();
    await lastGroup.click();
    await last.check();
    await last.uncheck();
    await kept();
    await button("Add graph").click();
    await expect(page.getByText("Add to graph 2", { exact: true })).toBeVisible();
    await kept();
    await button("Graph 1").click();
    await expect(page.getByText("Add to graph 1", { exact: true })).toBeVisible();
    await kept();
    await hidden.uncheck();
    await button("Sort by signal name").click();
    await kept();
    await search.fill("Group");
    const headings = page.locator(".series-list summary");
    await expect(headings.first()).toHaveText("Group 3");
    await expect(headings.last()).toHaveText("Group 200");
    await search.fill("Auxiliary");
    await expect(page.getByText("Auxiliary", { exact: true })).toHaveCount(2);
    await expect(page.getByRole("checkbox", { name: "Sensor 2", exact: true })).toBeVisible();
    const sensor = page.getByRole("checkbox", { name: "Sensor 2", exact: true });
    await sensor.check();
    await page.getByRole("checkbox", { name: "Hide empty signals" }).check();
    await expect(sensor).toBeChecked();
    await expect(page.getByRole("checkbox", { name: "Hidden empty signals (197)" })).toBeChecked();
    await sensor.click();
    await expect(sensor).toHaveCount(0);
    await expect(hidden).toBeChecked();
    await search.fill("");
    await kept();
    await lastGroup.click();
    await expect(last).toBeHidden();
    await search.fill("200 sensor");
    await expect(last).toBeVisible();
    // The tag appears before the debounced view. Keep the reader registered until the query
    // succeeds and close the recording to stop conversion polling before teardown.
    const view = page.waitForResponse(response => {
      if (!response.url().endsWith("/api/timeseries")) return false;
      const body = response.request().postDataJSON();
      return body.action === "view" && body.signals.includes("Sensor 200");
    });
    await search.press("Enter");
    await expect(button("Remove Sensor 200")).toBeVisible();
    expect((await view).ok()).toBeTruthy();
    await search.fill("");
    await expect(last).toBeChecked();
    await kept();
    // Hiding a group changes only the list, and restoring it brings back its fold.
    const group = page.getByRole("checkbox", { name: "Group 200", exact: true });
    const hideLast = async () => {
      await lastGroup.hover();
      await button("Hide group Group 200").click();
      await expect(lastGroup).toHaveCount(0);
      await expect(button("Hidden groups (1)")).toBeFocused();
    };
    await hideLast();
    await expect(button("Remove Sensor 200")).toBeVisible();
    await button("Hidden groups (1)").click();
    await expect(group).not.toBeChecked();
    await group.check();
    await page.keyboard.press("Escape");
    await expect(button("Choose groups")).toBeFocused();
    await kept();
    await hideLast();
    await button("Remove Sensor 200").click();
    await search.fill("200 sensor");
    await expect(page.getByText("In hidden groups: 1")).toBeVisible();
    await expect(last).toHaveCount(0);
    await search.press("Enter");
    await search.fill("");
    await expect(button("Remove Sensor 200")).toHaveCount(0);
    await button("Close " + recording).click();
    await expect(page.getByRole("tabpanel", { name: recording })).toHaveCount(0);

    // Other logs share the choice only through the same definition file.
    await tree("Repeat.test.bin").click();
    await option("Standard.def").dblclick();
    await expect(button("Hidden groups (1)")).toBeVisible();
    await expect(hidden).toBeChecked();
    await expect(lastGroup).toHaveCount(0);
    const define = async (from, to) => {
      await button(from).click();
      await button("Change definition").click();
      await option(to).dblclick();
      await expect(button(to)).toBeVisible();
    };
    await define("Standard.def", "Extended.def");
    await expect(button("Choose groups")).toBeVisible();
    await expect(lastGroup).toBeVisible();
    await define("Extended.def", "Standard.def");
    await button("Hidden groups (1)").click();
    await button("Turn all off").click();
    await expect(page.getByText("0 shown · 199 hidden")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByText("All groups are hidden.")).toBeVisible();
    await button("Choose groups").click();
    // With a search, the buttons change only the groups found.
    await page.getByRole("textbox", { name: "Search groups" }).fill("200");
    await button("Turn all on").click();
    await expect(page.getByText("1 shown · 198 hidden")).toBeVisible();
    await expect(lastGroup.first()).toBeVisible();
    // Empty signals in hidden groups are not counted twice.
    await expect(page.getByRole("checkbox", { name: "Hide empty signals" })).toBeChecked();
    await page.getByRole("textbox", { name: "Search groups" }).fill("");
    await button("Turn all on").click();
    await page.keyboard.press("Escape");
    await expect(button("Choose groups")).toBeVisible();
    await expect(hidden).toBeChecked();
    await button("Close Repeat.test.bin").click();
    await expect(page.getByRole("tabpanel", { name: "Repeat.test.bin" })).toHaveCount(0);
  } finally {
    for (const id of ["fixture.stream", "fixture.scope"]) await manage({ action: "unregister", id });
  }
}
