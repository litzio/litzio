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
  const mode = page.getByRole("checkbox", { name: "Mode", exact: true });
  const hover = async (graph, time) => {
    const box = await page.locator(".series-plot canvas").nth(graph).boundingBox();
    // Full time range is 0 to 20 s between the plot margins.
    await page.mouse.move(box.x + 96 + (box.width - 118) * time / 20, box.y + box.height / 2);
  };
  // Record labels, vertical joins, sloped lines and line widths of the latest screen paint or exported image.
  await page.evaluate(() => {
    const proto = CanvasRenderingContext2D.prototype;
    const { fillText, lineTo, moveTo, clearRect, stroke } = proto;
    const paint = { labels: [], joins: 0, slopes: 0, times: [], exported: [], widths: [] };
    let last, from;
    Object.assign(proto, {
      // The time labels have their own canvas, which is painted after the plots.
      clearRect(...args) {
        if (this.canvas.closest(".series-axis")) paint.times = [];
        else { paint.labels = []; paint.joins = paint.slopes = 0; paint.widths = []; }
        clearRect.apply(this, args);
      },
      stroke(...args) { paint.widths.push(this.lineWidth); stroke.apply(this, args); },
      fillText(...args) {
        if (this.canvas.closest(".series-axis")) paint.times.push(args[0]);
        else paint.labels.push(args[0]);
        if (!this.canvas.isConnected) paint.exported.push(args[0]);
        fillText.apply(this, args);
      },
      moveTo(...args) { last = undefined; from = args; moveTo.apply(this, args); },
      lineTo(...args) {
        if (last && last[0] === args[0] && last[1] !== args[1]) paint.joins++;
        if (from[0] !== args[0] && from[1] !== args[1]) paint.slopes++;
        last = from = args;
        lineTo.apply(this, args);
      },
    });
    window.seriesPaint = { paint, restore: () => Object.assign(proto, { fillText, lineTo, moveTo, clearRect, stroke }) };
  });
  const painted = () => page.evaluate(() => window.seriesPaint.paint);
  const reopen = async () => {
    await page.keyboard.press("Control+/");
    await page.getByRole("combobox", { name: "Search documents and commands" }).fill(">reopen closed tab");
    await page.getByRole("option", { name: "Reopen closed tab", exact: true }).click();
  };
  try {
    const csv = tree("Samples.csv");
    const chooser = page.getByRole("dialog", { name: "Choose a reader" });
    await tree("Frames.csv").press("Space");
    await expect(chooser).toContainText("Frames.csv");
    await expect(chooser.getByText("Cannot read this file as a regular CSV because no row with column names was found. Choose a reader for this file.", { exact: true })).toBeVisible();
    await expect(button("CSV")).toHaveCount(0);
    await expect(button("Reading settings")).toHaveCount(0);
    await button("Samples · Stream").click();
    await expect(option("Standard.def")).toBeVisible();
    await page.keyboard.press("Escape");

    await tree("Range.csv").click();
    await expect(chooser.getByText("Cannot read as a regular CSV. 3행 시간축 열 'Elapsed'의 값이 안전한 수 범위를 넘습니다. Choose a reader for this file.", { exact: true })).toBeVisible();
    await button("Reading settings").click();
    await expect(page.getByRole("dialog", { name: "Reading settings" })).toContainText("1e20");
    await page.keyboard.press("Escape");

    // Even a readable CSV uses the explicitly linked reader on subsequent opens.
    await csv.click();
    await expect(page.getByRole("checkbox", { name: "Level", exact: true })).toBeVisible();
    await button("Close Samples.csv").click();
    await csv.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Time series viewer" }).click();
    await expect(button("CSV")).toBeVisible();
    await button("Samples · Stream").click();
    await option("Standard.def").dblclick();
    await button("Standard.def").click();
    await expect(button("Forget definition")).toBeEnabled();
    await page.keyboard.press("Escape");
    await button("Close Samples.csv").click();
    await csv.click();
    await expect(page.getByText("Remembered file")).toBeVisible();
    await expect(gate).toBeVisible();
    await button("Close Samples.csv").click();
    await reopen();
    await expect(page.getByText("Remembered file")).toBeVisible();
    await expect(button("Standard.def")).toBeVisible();
    await button("Close Samples.csv").click();
    pluginFixture.changeSeriesLog();
    await csv.click();
    await expect(page.getByRole("dialog", { name: /Log changed/ })).toBeVisible();
    await option("Extended.def").dblclick();
    await expect(button("Extended.def")).toBeVisible();
    await button("Close Samples.csv").click();

    await tree("Scope.wave").dblclick();
    await draw();
    await mode.check();
    const slow = "은하 모의 시험대 반복 운전 안정성 확인 시험 01 구간 · 저속 회전";
    const fast = "은하 모의 시험대 반복 운전 안정성 확인 시험 02 구간 · 고속 회전";
    const values = page.getByRole("row", { name: /Mode/ }).getByRole("cell");
    await expect(values.first()).toHaveAccessibleName("1 · " + slow);
    await expect(values.nth(1)).toHaveAccessibleName("2 · " + fast);
    await expect(values.first().getByTitle(slow)).toBeVisible();
    // The difference, minimum and maximum coincide with named values.
    await expect(values).toHaveText(["1 · " + slow, "2 · " + fast, "1", "1.574468", "1.650274", "1", "2"]);
    await hover(0, 7.4);
    const readings = page.locator(".series-readout > div");
    await expect(readings.filter({ hasText: "Mode" })).toHaveText("Mode≈ 1 · " + slow);
    await hover(0, 8);
    await expect(readings.filter({ hasText: "Gate" })).toHaveText("Gate≈ 0");
    if (screenshots) {
      await button("Collapse Explorer").click();
      await page.evaluate(async () => (await import("/src/i18n.ts")).i18n.changeLanguage("ko"));
      for (const [width, theme] of [[1920, "light"], [1440, "light"], [1440, "dark"], [640, "dark"]]) {
        await page.setViewportSize({ width, height: width === 1920 ? 1080 : 900 });
        await page.evaluate(async theme => (await import("/src/theme.ts")).applyTheme(theme), theme);
        await page.evaluate(() => document.fonts.ready.then(() => {}));
        await hover(0, 7.4);
        await expect(page.locator(".series-readout")).toContainText(slow);
        await page.screenshot({ path: "tmp/reader-shots/after-" + width + "-" + theme + ".png", animations: "disabled",
          style: "[data-brand-dark] + span { visibility: hidden }" });
      }
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page.evaluate(async () => (await import("/src/i18n.ts")).i18n.changeLanguage("en"));
      await page.evaluate(async () => (await import("/src/theme.ts")).applyTheme("light"));
      await button("Expand Explorer").click();
    }
    await mode.uncheck();
    if (screenshots) {
      await gate.uncheck();
      await page.getByRole("checkbox", { name: "Supply" }).check();
      await button("Add graph").click();
      await gate.check();
      await mode.check();
      await expect(page.getByRole("row", { name: /Mode/ }).getByRole("cell").last()).toHaveText(/\d/);
      await capture("units-1920-light");
      await page.setViewportSize({ width: 1440, height: 900 });
      await capture("units-1440-light");
      await page.evaluate(async () => (await import("/src/theme.ts")).applyTheme("dark"));
      await hover(0, 7.4);
      await expect(page.locator(".series-readout")).toBeVisible();
      await page.screenshot({ path: "tmp/reader-shots/units-hover-1440-dark.png", animations: "disabled",
        style: "[data-brand-dark] + span { visibility: hidden }" });
      await page.evaluate(async () => (await import("/src/theme.ts")).applyTheme("light"));
      const download = page.waitForEvent("download");
      await button("Graph images").click();
      await page.getByRole("menuitem", { name: "Save all graphs as PNG" }).click();
      await (await download).saveAs("tmp/reader-shots/units-image.png");
      await page.setViewportSize({ width: 1920, height: 1080 });
      await button("Remove graph 2").click();
      await page.getByRole("checkbox", { name: "Supply" }).uncheck();
      await draw();
    }
    // Units follow the values, and rows without one keep their digits in the same column.
    const voltage = page.getByRole("row", { name: /Voltage/ }).getByRole("cell");
    await expect(voltage).toHaveText(Array(7).fill(/^-?\d[\d.e-]* V$/));
    await expect(page.getByRole("row", { name: /Gate/ }).getByRole("cell").last()).toHaveText("1");
    const edges = await page.locator(".series-table tbody tr").evaluateAll(rows => rows.map(row => {
      const digits = document.createRange();
      digits.selectNodeContents(row.lastElementChild.firstChild);
      return Math.round(digits.getBoundingClientRect().right);
    }));
    expect(new Set(edges).size).toBe(1);
    // Gate falls at 1.5 s. Just before that the drawn value is still 1, though the next sample is nearer.
    await hover(0, 1.4);
    await expect(readings.filter({ hasText: "Gate" })).toHaveText("Gate≈ 1 · 열림");
    await expect(readings.filter({ hasText: "Voltage" })).toHaveText(/≈ -?[\d.]+ V$/);
    await page.mouse.move(1, 1);
    // Gate has no unit, so the shared axis has none. It steps 13 times while Voltage stays sloped.
    await expect.poll(painted).toMatchObject({ joins: 13 });
    expect((await painted()).labels).not.toContain("V");
    await gate.uncheck();
    await expect.poll(painted).toMatchObject({ joins: 0, labels: expect.arrayContaining(["V"]) });
    await page.evaluate(() => { window.seriesPaint.paint.labels = []; });
    const saved = page.waitForEvent("download");
    await button("Graph images").click();
    await page.getByRole("menuitem", { name: "Save all graphs as PNG" }).click();
    await saved;
    expect((await painted()).labels).toContain("V");
    await gate.check();
    await draw();
    // No sample lies in this range. Gate holds 1 from 1 s and Voltage joins 1.4 s and 1.45 s.
    await page.locator(".series-axis canvas").dblclick();
    await page.getByLabel("Start time").fill("1.41");
    await page.getByLabel("End time").fill("1.44");
    await page.keyboard.press("Enter");
    // The previous plot keeps its -3 to 3 axis until this view arrives. An empty view would show -1 to 1.
    await expect.poll(async () => {
      const { labels, joins, slopes } = await painted();
      return { joins, slopes, fitted: !labels.includes("-1") };
    }).toEqual({ joins: 0, slopes: 1, fitted: true });
    await hover(0, 10);
    await expect(readings.filter({ hasText: "Gate" })).toHaveText("Gate≈ 1 · 열림");
    await expect(readings.filter({ hasText: "Voltage" })).toHaveText(/≈ 2\.99\d* V$/);
    await page.mouse.move(1, 1);
    await button("Fit time axis").click();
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
    await expect(restored.first()).toHaveText("1 · 열림");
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
    // Long names stay distinct everywhere, and the header grows without shrinking the plot.
    await page.setViewportSize({ width: 1440, height: 900 });
    await tree("Names.wave").click();
    const sensors = "Bench_Tx04_CalibrationSensors.BENCH_CAL_TX04_", states = "Bench_DetailStatus.BENCH_DET_";
    const checkbox = name => page.getByRole("checkbox", { name, exact: true });
    const enable = states + "Enable", gain = sensors + "Main_HighSideCurrentGain";
    await expect(checkbox(gain)).toBeChecked();
    const plot = page.locator(".series-plot canvas");
    for (const name of ["Main_HighSideCurrentOffset", "Main_HighSideVoltageGain", "Aux_BusVoltageScale", "Enable"]) await checkbox(sensors + name).check();
    for (const name of ["StateMachine_OperatingPhase", "FaultLatch_PrimaryOverCurrent", "FaultLatch_SecondaryOverVoltage", "Enable"]) await checkbox(states + name).check();
    await expect(page.locator(".series-table tbody tr")).toHaveCount(9);
    await expect(page.locator(".series-table tbody tr").last().getByRole("cell").last()).toHaveText(/\d/);
    // Long signal lists must scroll locally, leaving the plot and measurements in the window.
    await expect(page.locator(".series-list + .scrollbar")).toBeVisible();
    await expect.poll(() => page.locator(".series-view").evaluate(view => view.scrollHeight - view.clientHeight)).toBe(0);
    if (screenshots) {
      const shot = name => page.screenshot({ path: "tmp/reader-shots/" + name + ".png", animations: "disabled",
        style: "[data-brand-dark] + span { visibility: hidden }" });
      await capture("names-1440-light");
      const download = page.waitForEvent("download");
      await button("Graph images").click();
      await page.getByRole("menuitem", { name: "Save all graphs as PNG" }).click();
      await (await download).saveAs("tmp/reader-shots/names-image.png");
      await page.evaluate(async () => (await import("/src/theme.ts")).applyTheme("dark"));
      await page.locator(".series-tags").getByText("FaultLatch_SecondaryOverVoltage").hover();
      await shot("lines-emphasis-1440-dark");
      await page.setViewportSize({ width: 1920, height: 1080 });
      await capture("names-1920-dark");
      await button("Move " + enable + " to a new graph below").click();
      await capture("lines-split-1920-dark");
      await button("Remove graph 2").click();
      await checkbox(enable).check();
      await hover(0, 7.4);
      await expect(page.locator(".series-readout")).toBeVisible();
      await shot("names-hover-1920-dark");
      await page.setViewportSize({ width: 640, height: 900 });
      await capture("names-640-dark");
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.evaluate(async () => (await import("/src/theme.ts")).applyTheme("light"));
    }
    const shown = ["Main_HighSideCurrentGain", "Main_HighSideCurrentOffset", "Main_HighSideVoltageGain", "Aux_BusVoltageScale",
      "Bench_Tx04_CalibrationSensors · Enable", "StateMachine_OperatingPhase", "FaultLatch_PrimaryOverCurrent",
      "FaultLatch_SecondaryOverVoltage", "Bench_DetailStatus · Enable"];
    await expect(page.locator(".series-tags .series-name")).toHaveText(shown);
    await expect(page.locator(".series-table .series-name")).toHaveText(shown);
    await expect(page.locator(".series-list label").filter({ has: checkbox(enable) })).toHaveText("Enable");
    await expect(page.locator(".series-table").getByTitle(gain, { exact: true })).toBeVisible();
    await hover(0, 7.4);
    await expect(page.locator(".series-readout .series-name")).toHaveText(shown);
    // The palette has seven colors, so the eighth and ninth signals repeat the first two with a dashed line.
    const samples = area => page.locator(area + " .series-sample path").evaluateAll(lines =>
      lines.map(line => getComputedStyle(line).stroke + " " + line.getAttribute("stroke-dasharray")));
    const lines = await samples(".series-tags");
    expect(lines.map(line => line.endsWith("null"))).toEqual([...Array(7).fill(true), false, false]);
    expect(new Set(lines).size).toBe(9);
    expect(await samples(".series-table")).toEqual(lines);
    expect(await samples(".series-readout")).toEqual(lines);
    expect((await samples(".series-list")).sort()).toEqual([...lines].sort());
    // Pointing at or focusing a name only repaints the plots.
    await page.mouse.move(1, 1);
    const widest = async () => Math.max(...(await painted()).widths);
    await expect.poll(widest).toBeLessThan(2);
    let requests = 0;
    const count = request => { if (request.url().endsWith("/api/timeseries")) requests++; };
    page.on("request", count);
    for (const area of [".series-tags", ".series-table"]) {
      await page.locator(area).getByText("Main_HighSideVoltageGain").hover();
      await expect.poll(widest).toBeGreaterThan(2);
      await page.mouse.move(1, 1);
      await expect.poll(widest).toBeLessThan(2);
    }
    await button("Remove " + gain).focus();
    await page.keyboard.press("Tab");
    await expect(button("Move " + gain + " to a new graph below")).toBeFocused();
    await expect.poll(widest).toBeGreaterThan(2);
    await page.getByRole("textbox", { name: "Search signals" }).focus();
    await expect.poll(widest).toBeLessThan(2);
    page.off("request", count);
    expect(requests).toBe(0);
    await page.evaluate(() => { window.seriesPaint.paint.exported = []; });
    const picture = page.waitForEvent("download");
    await button("Graph images").click();
    await page.getByRole("menuitem", { name: "Save all graphs as PNG" }).click();
    await picture;
    expect((await painted()).exported).toEqual(expect.arrayContaining(shown));
    const tops = await page.locator(".series-tags > *").evaluateAll(items => items.map(item => item.getBoundingClientRect().top));
    expect(new Set(tops).size).toBeGreaterThan(1);
    const close = await button("Copy graph 1 as image").boundingBox();
    expect(Math.abs(close.y - tops[0])).toBeLessThan(2);
    expect(await plot.evaluate(el => el.clientHeight)).toBeGreaterThanOrEqual(174);
    // Closing the editor untouched keeps the short name out of the saved names.
    const rename = page.getByRole("button", { name: "Change display name for " + enable, exact: true });
    await rename.press("F2");
    await page.keyboard.press("Enter");
    await expect(rename).toBeFocused();
    await rename.press("F2");
    await page.getByRole("textbox", { name: "Change display name for " + enable }).fill("Run");
    await page.keyboard.press("Enter");
    await expect(page.locator(".series-list label").filter({ has: checkbox("Run · " + enable) })).toHaveText("RunEnable");
    // The open list stays put while the added signals push its button away.
    await button("Select signals for graph 1").click();
    const picker = page.getByRole("dialog", { name: "Select signals for graph 1" });
    const place = await picker.boundingBox();
    await picker.getByRole("checkbox", { name: sensors + "Main_HighSideVoltageOffset", exact: true }).check();
    await expect(page.locator(".series-tags .series-name")).toHaveCount(10);
    expect(await picker.boundingBox()).toEqual(place);
    await page.keyboard.press("Escape");
    // The closing list still holds a second row for each signal.
    await expect(picker).toBeHidden();
    // Moving a dashed signal out leaves it alone with its color, so its line becomes solid.
    const moving = states + "FaultLatch_SecondaryOverVoltage";
    const entry = page.locator(".series-list label").filter({ has: checkbox(moving) });
    await expect(entry.locator("path")).toHaveAttribute("stroke-dasharray", /\d/);
    const split = button("Move " + moving + " to a new graph below");
    const spots = () => page.locator(".series-tags > *").evaluateAll(items => items.map(item => item.getBoundingClientRect().x));
    const still = await spots();
    await page.locator(".series-tags").getByText("FaultLatch_SecondaryOverVoltage").hover();
    await expect(split).toHaveCSS("opacity", "1");
    expect(await spots()).toEqual(still);
    await split.press("Enter");
    await expect(button("Graph 2")).toBeFocused();
    await expect(button("Graph 2")).toHaveAttribute("aria-current", "true");
    await expect(plot).toHaveCount(2);
    await expect(split).toHaveCount(0);
    await expect(checkbox(moving)).toBeChecked();
    await expect(entry.locator("path")).not.toHaveAttribute("stroke-dasharray");
    await expect(page.locator(".series-list label").filter({ has: checkbox(gain) })).toHaveText("Main_HighSideCurrentGainG1");
    await expect(checkbox(gain)).toHaveAccessibleDescription("In graph 1");
    await expect(page.getByRole("rowheader", { name: gain })).toHaveText("G1Main_HighSideCurrentGain");
    await expect(page.getByRole("rowheader", { name: gain })).toHaveAccessibleDescription("In graph 1");
    // Only the lowest graph has time labels, on screen and in the picture of all graphs. No value reaches 15.
    await expect.poll(painted).toMatchObject({ times: expect.arrayContaining(["15"]), labels: expect.not.arrayContaining(["15"]) });
    for (const save of [async () => {
      await plot.first().click({ button: "right" });
      await page.getByRole("menuitem", { name: "Save as PNG" }).click();
    }, async () => {
      await button("Graph images").click();
      await page.getByRole("menuitem", { name: "Save all graphs as PNG" }).click();
    }]) {
      await page.evaluate(() => { window.seriesPaint.paint.exported = []; });
      const file = page.waitForEvent("download");
      await save();
      await file;
      expect((await painted()).exported.filter(text => text === "15")).toHaveLength(1);
    }
    if (screenshots) {
      const third = page.locator(".series-tags").getByRole("button", { name: "Move " + sensors + "Main_HighSideVoltageGain to a new graph below", exact: true });
      await third.click();
      await expect(plot).toHaveCount(3);
      await checkbox(sensors + "Aux_LowSideVoltageGain").check();
      await expect(page.locator(".series-table tbody tr").last().getByRole("cell").last()).toHaveText(/\d/);
      await capture("layout-1440-light");
      for (const [name, open] of [["layout-image", async () => {
        await plot.first().click({ button: "right" });
        await page.getByRole("menuitem", { name: "Save as PNG" }).click();
      }], ["layout-image-all", async () => {
        await button("Graph images").click();
        await page.getByRole("menuitem", { name: "Save all graphs as PNG" }).click();
      }]]) {
        const download = page.waitForEvent("download");
        await open();
        await (await download).saveAs("tmp/reader-shots/" + name + ".png");
      }
      const splitter = page.getByRole("separator", { name: "Signal panel width" });
      while (Number(await splitter.getAttribute("aria-valuenow")) > 168) {
        await splitter.press("ArrowLeft");
        await page.waitForTimeout(50);
      }
      await capture("layout-narrow-1440-light");
      await splitter.dblclick();
      await page.evaluate(async () => (await import("/src/theme.ts")).applyTheme("dark"));
      await page.setViewportSize({ width: 1920, height: 1080 });
      await capture("layout-1920-dark");
      await page.setViewportSize({ width: 640, height: 900 });
      await page.evaluate(async () => (await import("/src/i18n.ts")).i18n.changeLanguage("ko"));
      await capture("layout-640-dark");
      await page.locator(".series-table").evaluate(el => el.scrollTo(150, 60));
      await capture("layout-640-scrolled");
      await page.evaluate(async () => (await import("/src/i18n.ts")).i18n.changeLanguage("en"));
      await page.evaluate(async () => (await import("/src/theme.ts")).applyTheme("light"));
    }
    await button("Close Names.wave").click();
    await page.setViewportSize({ width: 1920, height: 1080 });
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
    await reopen();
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
    const hiddenCount = page.getByTitle("In hidden groups: 1", { exact: true });
    await expect(hiddenCount).toBeVisible();
    await expect(hiddenCount.getByText("1", { exact: true })).toBeVisible();
    await expect(hiddenCount).toContainText("In hidden groups: 1");
    await expect(last).toHaveCount(0);
    await search.press("Enter");
    await search.fill("");
    await expect(button("Remove Sensor 200")).toHaveCount(0);
    await button("Close " + recording).click();
    await expect(page.getByRole("tabpanel", { name: recording })).toHaveCount(0);

    // A message to the assistant carries the groups hidden in this file when it is sent. Unnamed groups go by number.
    const sent = [];
    const settings = { provider: "codex", permissionMode: "read-only", model: "gpt-6-luna", reasoningEffort: "low" };
    await page.route("**/api/assistant/settings*", route => route.fulfill({ json: settings }));
    await page.route("**/api/assistant/models*", route => route.fulfill({ json: { provider: "codex", models: [{ id: "luna", model: settings.model,
      displayName: "GPT Luna", defaultReasoningEffort: "low", supportedReasoningEfforts: [{ reasoningEffort: "low" }] }] } }));
    await page.route("**/api/assistant/diagnostics*", route => route.fulfill({ json: { provider: "codex", connected: true, account: { type: "chatgpt" } } }));
    const conversation = { ...settings, id: "log", title: "Log", folders: [], createdAt: 1, updatedAt: 1, turns: [] };
    await page.route("**/api/assistant/conversations*", route => {
      if (route.request().method() !== "POST") return route.fulfill({ json: /[?&]id=/.test(route.request().url()) ? conversation : [] });
      const body = route.request().postDataJSON();
      sent.push(body);
      conversation.turns.push({ id: "turn-" + sent.length, status: "completed", items: [{ id: body.submissionId, kind: "user", submissionId: body.submissionId, text: body.message }] });
      return route.fulfill({ json: { submission: { id: body.submissionId, status: "accepted", conversationId: "log" }, conversation } });
    });
    const composer = page.getByTestId("assistant-panel").getByRole("textbox", { name: "Message assistant", exact: true });
    const send = async () => {
      const count = sent.length;
      await expect(composer).toBeEnabled();
      await composer.fill("Average current " + count);
      await composer.press("Enter");
      await expect.poll(() => sent.length).toBe(count + 1);
      return sent.at(-1);
    };
    const carried = async () => {
      const { path, ...groups } = (await send()).document;
      expect(path.endsWith("Repeat.test.bin")).toBe(true);
      return groups;
    };

    // Other logs share the choice only through the same definition file.
    await tree("Repeat.test.bin").click();
    await option("Standard.def").dblclick();
    await expect(button("Hidden groups (1)")).toBeVisible();
    await expect(hidden).toBeChecked();
    await expect(lastGroup).toHaveCount(0);
    await page.keyboard.press("Control+Shift+y");
    expect(await carried()).toEqual({ hiddenGroups: [200] });
    const define = async (from, to) => {
      await button(from).click();
      await button("Change definition").click();
      await option(to).dblclick();
      await expect(button(to)).toBeVisible();
    };
    await define("Standard.def", "Extended.def");
    await expect(button("Choose groups")).toBeVisible();
    await expect(lastGroup).toBeVisible();
    expect(await carried()).toEqual({});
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
    await page.keyboard.press("Escape");
    await expect(page.getByRole("textbox", { name: "Search groups" })).toHaveCount(0);
    expect(await carried()).toEqual({ shownGroups: [200] });
    // The same file attached from its tab carries them while another tab is active, and only once beside the active file.
    const log = sent.at(-1).document.path;
    const attach = async () => {
      await page.getByRole("tab", { name: "Repeat.test.bin", exact: true }).click({ button: "right" });
      await page.getByRole("menuitem", { name: "Add to chat", exact: true }).click();
      await expect(page.locator(".assistant-composer .assistant-reference")).toHaveText(["Repeat.test.bin"]);
    };
    await attach();
    expect(await send()).toMatchObject({ document: { path: log, shownGroups: [200] }, references: [log] });
    await attach();
    await page.getByRole("tab", { name: /^technical-document\.md/ }).click();
    const other = await send();
    expect(other.document).toEqual({ path: initial.path });
    expect(other.references).toEqual([{ path: log, shownGroups: [200] }]);
    await page.getByRole("tab", { name: "Repeat.test.bin", exact: true }).click();
    await button("Hidden groups (198)").click();
    // Empty signals in hidden groups are not counted twice.
    await expect(page.getByRole("checkbox", { name: "Hide empty signals" })).toBeChecked();
    await page.getByRole("textbox", { name: "Search groups" }).fill("");
    await button("Turn all on").click();
    await page.keyboard.press("Escape");
    await expect(button("Choose groups")).toBeVisible();
    await expect(hidden).toBeChecked();
    expect(await carried()).toEqual({});
    await button("Close Repeat.test.bin").click();
    await expect(page.getByRole("tabpanel", { name: "Repeat.test.bin" })).toHaveCount(0);

    // Parent toggles affect only this tab. A repeated name shares one saved choice across parents.
    await tree("Mixed.test.bin").click();
    await option("Standard.def").dblclick();
    const toggles = page.getByRole("group", { name: "Parent groups · this tab only" });
    const parentToggle = name => toggles.getByRole("button", { name, exact: true });
    const check = name => page.getByRole("checkbox", { name, exact: true });
    const output = check("B.Status.Vout");
    await expect(button("A.Status")).toHaveText("Status");
    await button("B.Status").press("Space");
    await expect(output).toBeHidden();
    await search.fill("Vout");
    await output.check();
    await search.fill("");
    await expect(output).toBeChecked();
    await parentToggle("A").press("Enter");
    await expect(parentToggle("All")).toHaveAttribute("aria-pressed", "mixed");
    await expect(button("A.Status")).toBeHidden();
    await expect(button("A.Other")).toBeVisible();
    await expect(page.locator(".series-tags:visible")).toContainText("A.Status · Vout");
    expect((await send()).document.hiddenGroups).toEqual(["A.Status"]);
    await button("Choose groups").click();
    await check("A").press("Space");
    await expect(check("B")).toBeChecked({ indeterminate: true });
    await page.keyboard.press("Escape");
    await expect(check("Second")).toBeHidden();
    expect((await send()).document.hiddenGroups).toEqual(["A.Status", "Shared"]);
    await parentToggle("All").click();
    await expect(parentToggle("A")).toHaveAttribute("aria-pressed", "true");
    await expect(button("A.Status")).toBeHidden();
    await parentToggle("B").click();
    await search.fill("Vout");
    await button("Show all groups").click();
    await expect(search).toHaveValue("Vout");
    await expect(output).toBeChecked();
    await expect(check("A.Status.Vout")).toBeChecked();
    await expect(button("Choose groups")).toBeVisible();
    await search.fill("");
    await parentToggle("All").click();
    await expect(button("A.Other")).toBeVisible();
    await expect(button("B.Status")).toBeHidden();
    await expect(page.getByRole("row", { name: /B\.Status\.Vout/ }).getByRole("cell").last()).toHaveText("2");
    await button("Close Mixed.test.bin").click();
  } finally {
    await page.evaluate(() => window.seriesPaint.restore());
    for (const id of ["fixture.stream", "fixture.scope"]) await manage({ action: "unregister", id });
  }
}
