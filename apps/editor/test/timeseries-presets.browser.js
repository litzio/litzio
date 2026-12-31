async (page, { expect, openFolderPicker, screenshots, pluginFixture }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const initial = await (await page.request.get(page.url().split("/").slice(0, 3).join("/") + "/api/document")).json();
  const sep = initial.path.includes("\\") ? "\\" : "/";
  const folder = [...initial.path.split(sep).slice(0, -4), "tmp", "samples"].join(sep);
  const tree = name => page.getByRole("treeitem", { name, exact: true });
  const button = name => page.getByRole("button", { name, exact: true });
  const menu = button("Presets");
  const input = page.getByLabel("Preset name", { exact: true });
  const axis = page.getByRole("combobox", { name: "Time axis" });
  const signal = "Current_sensor_output_after_temperature_compensation_channel_01";
  const voltage = button("Signal color: Voltage");
  const pair = "Voltage and current across the complete measurement interval";
  const save = async name => {
    await menu.click();
    await input.fill(name);
    await button("Save").click();
    await expect(input).toBeHidden();
  };
  const capture = async name => {
    if (!screenshots) return;
    await page.mouse.move(1, 1);
    await page.evaluate(() => document.fonts.ready.then(() => {}));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.screenshot({ path: "tmp/presets/" + name + ".png", animations: "disabled",
      style: ["reading", "gaps"].includes(name) || name.startsWith("plugin-") ? "[data-brand-dark] + span { visibility: hidden }" : "" });
  };
  await openFolderPicker(page);
  await page.getByTestId("folder-path").fill(folder);
  await page.getByTestId("folder-open").click();
  await tree("Full.csv").click();
  await menu.click();
  await expect(page.getByText("No matching presets")).toBeVisible();
  await capture("empty");
  await page.keyboard.press("Escape");
  await save("Overview");
  const origin = await page.evaluate(() => location.origin);
  const manage = async data => {
    const response = await page.request.post(origin + "/api/plugins", { headers: { Origin: origin }, data });
    expect((await response.json()).receipt.outcome).toBe("success");
  };
  const id = "fixture.signals";
  await manage({ action: "install", directory: pluginFixture.directory });
  try {
    await menu.click();
    await expect(button("Delete preset Overview")).toBeVisible();
    const rejectSave = route => route.request().postDataJSON()?.action === "preset-save"
      ? route.fulfill({ status: 400, json: { code: "request", error: "Invalid name" } }) : route.continue();
    await page.route("**/api/timeseries", rejectSave);
    try {
      await input.fill("Invalid");
      await expectSteadyLayout(page.locator(".series-presets"), async () => {
        await button("Save").click();
        await expect(page.locator(".series-presets").getByRole("alert")).toBeVisible();
      });
    } finally { await page.unroute("**/api/timeseries", rejectSave); }
    await expect(page.getByRole("button", { name: /^Delete preset / })).toHaveCount(1);
    for (const label of ["Timing trace", "Voltage trace"]) {
      await expect(page.getByRole("button", { name: new RegExp(label) }).getByText("Signals", { exact: true })).toBeVisible();
    }
    await expect(page.getByText(/fixture\.signals\//)).toHaveCount(0);
    if (screenshots) {
      for (const theme of ["light", "dark"]) {
        await page.evaluate(async mode => (await import("/src/theme.ts")).applyTheme(mode), theme);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await capture("plugin-1920-" + theme);
      }
    }
    for (const [label, name] of [["Timing trace", "Seconds"], ["Voltage trace", "Voltage"]]) {
      await page.getByRole("button", { name: new RegExp(label) }).click();
      await expect(page.getByText(label + " · Signals", { exact: true })).toBeVisible();
      await button("Apply").click();
      await expect(button("Remove " + name)).toBeVisible();
      if (name === "Voltage") {
        await voltage.click();
        await expect(button("Red")).toHaveAttribute("aria-pressed", "true");
        await page.keyboard.press("Escape");
      }
      await menu.click();
    }
    await page.keyboard.press("Escape");
    await manage({ action: "disable", id });
    await menu.click();
    await expect(button("Delete preset Overview")).toBeVisible();
    await expect(page.getByRole("button", { name: /Timing trace|Voltage trace/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
  } finally {
    await manage({ action: "unregister", id });
  }
  await axis.selectOption("Seconds");
  await expect(axis).toHaveValue("Seconds");
  await button("Remove Elapsed").click();
  await page.getByRole("checkbox", { name: "Voltage" }).check();
  const canvas = page.getByLabel("Graph 1", { exact: true });
  const box = await canvas.boundingBox();
  await canvas.dblclick({ position: { x: 30, y: box.height / 2 } });
  await page.getByLabel("Minimum value").fill("-2");
  await page.getByLabel("Maximum value").fill("2");
  await button("Apply").click();
  await button("Add graph").click();
  await page.getByRole("checkbox", { name: signal }).check();
  await button("Hide measurements").click();
  await voltage.click();
  await button("Teal").click();
  const chosen = await voltage.evaluate(el => getComputedStyle(el).color);
  await button("Change display name for Voltage").dblclick();
  const displayName = page.getByRole("textbox", { name: "Change display name for Voltage" });
  await displayName.fill("Supply");
  await displayName.press("Enter");
  await save(pair);
  await tree("Second.csv").click();
  await expect(axis).toHaveValue("Elapsed");
  await menu.click();
  await page.getByText(pair, { exact: true }).click();
  await button("Apply").click();
  await expect(axis).toHaveValue("Seconds");
  await expect(button("Y fixed")).toBeVisible();
  await expect(button("Show measurements")).toBeVisible();
  await expect(button("Change display name for Supply · Voltage")).toHaveText("Supply");
  await expect(button("Signal color: Supply · Voltage")).toHaveCSS("color", chosen);
  await button("Signal color: " + signal).click();
  await expect(button("Automatic")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(button("Remove " + signal)).toBeVisible();
  await page.getByRole("checkbox", { name: "Elapsed", exact: true }).check();
  await button("Signal color: Elapsed").click();
  await expect(button("Automatic")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await button("Remove Elapsed").click();
  await menu.click();
  await expect(page.getByText("2/2 match")).toBeVisible();
  if (screenshots) {
    for (const width of [1440, 1920]) {
      const redraw = page.waitForEvent("requestfinished", async request => request.url().endsWith("/api/timeseries") &&
        request.postDataJSON().action === "view" && (await request.response())?.ok());
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 1080 });
      await redraw;
      for (const theme of ["light", "dark"]) {
        await page.evaluate(async mode => (await import("/src/theme.ts")).applyTheme(mode), theme);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await capture(width + "-" + theme);
      }
    }
  }
  await page.getByText("Overview", { exact: true }).click();
  await button("Cancel").click();
  await expect(button("Graph 2")).toBeVisible();
  await expect(input).toBeVisible();
  await page.getByText("Overview", { exact: true }).click();
  await button("Apply").click();
  await expect(axis).toHaveValue("Elapsed");
  await expect(button("Graph 2")).toHaveCount(0);
  await expect(button("Hide measurements")).toBeVisible();
  await voltage.click();
  await expect(button("Automatic")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await button("Close Second.csv").click();
  await button("Close Full.csv").click();
  await tree("Partial.csv").click();
  await expect(axis).toHaveValue("Elapsed Time");
  await menu.click();
  await expect(page.getByText("1/2 match")).toBeVisible();
  await page.getByText(pair, { exact: true }).click();
  await expect(page.getByText("Missing signals (1)")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: signal })).toBeVisible();
  await capture("missing");
  await button("Apply").click();
  await expect(axis).toHaveValue("Seconds");
  await expect(button("Y fixed")).toBeVisible();
  await expect(button("Remove Supply · Voltage")).toBeVisible();
  await expect(button("Graph 2")).toHaveCount(0);
  await menu.click();
  await expect(page.getByText("1/1 match")).toBeVisible();
  await page.getByText("Overview", { exact: true }).click();
  await button("Apply").click();
  await expect(axis).toHaveValue("Elapsed Time");
  await expect(button("Remove Voltage")).toBeVisible();
  await menu.click();
  await expect(page.getByText("1/1 match")).toBeVisible();
  await input.fill("Overview");
  await button("Save").click();
  await button("Overwrite").click();
  await expect(input).toBeHidden();
  await menu.click();
  await button("Delete preset " + pair).click();
  await button("Delete").click();
  await expect(input).toBeHidden();
  await menu.click();
  await expect(page.getByText("1/1 match")).toBeVisible();
  await expect(page.getByText(pair, { exact: true })).toHaveCount(0);
  await button("Delete preset Overview").click();
  await button("Delete").click();
  await expect(input).toBeHidden();
  await button("Close Partial.csv").click();
  await tree("Wave.csv").click();
  const dialog = page.getByRole("dialog", { name: "Reading settings" });
  await expect(dialog).toContainText("Synthetic waveform");
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(dialog.getByLabel("Header row")).toHaveValue("3");
  await expect(dialog.getByLabel("Delimiter")).toHaveValue(";");
  const horizontal = dialog.getByLabel("Horizontal axis");
  await horizontal.focus();
  await page.keyboard.press("Home");
  await expect(horizontal.locator("option:checked")).toHaveText("Seconds");
  await capture("reading");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(axis).toHaveValue("Seconds");
  await page.getByText("Excluded columns (2)").click();
  await expect(page.getByText("State · First text at row 4")).toBeVisible();
  await expect(page.getByText("Spare · Empty column")).toBeVisible();
  // The waveform crosses the middle band only if a line bridges the missing samples.
  await expect.poll(() => canvas.evaluate(node => {
    const w = node.width, h = node.height;
    const data = node.getContext("2d").getImageData(0, 0, w, h).data;
    const ink = [false, false, false];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 2] - data[i] > 60 && data[i + 3] > 100) {
        const x = (i / 4 % w) / w;
        if (x < .35) ink[0] = true;
        if (x > .49 && x < .55) ink[1] = true;
        if (x > .7) ink[2] = true;
      }
    }
    return ink;
  })).toEqual([true, false, true]);
  await capture("gaps");
  await save("Wave");
  await button("Reading settings").click();
  await horizontal.selectOption({ label: "Row number" });
  await button("Apply").click();
  await expect(button("Remove Seconds")).toBeVisible();
  await menu.click();
  await page.getByText("Wave", { exact: true }).click();
  await button("Apply").click();
  await expect(axis).toHaveValue("Seconds");
  await expect(button("Remove Level")).toBeVisible();
  await button("Close Wave.csv").click();
  await tree("Wave.csv").click();
  await dialog.getByLabel("Presets").selectOption({ label: "Wave" });
  await button("Apply").click();
  await expect(axis).toHaveValue("Seconds");
  await menu.click();
  await button("Delete preset Wave").click();
  await button("Delete").click();
  await expect(input).toBeHidden();
}
