async (page, { expect, openFolderPicker }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const initial = await (await page.request.get(page.url().split("/").slice(0, 3).join("/") + "/api/document")).json();
  const sep = initial.path.includes("\\") ? "\\" : "/";
  const folder = [...initial.path.split(sep).slice(0, -4), "tmp", "signals"].join(sep);
  const tree = (name) => page.getByRole("treeitem", { name, exact: true });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await openFolderPicker(page);
  await page.getByTestId("folder-path").fill(folder);
  await page.getByTestId("folder-open").click();
  await tree("Notes.csv").click();
  const notes = page.getByRole("dialog", { name: "Notes.csv" });
  await expect(notes).toContainText("File information");
  await expect(notes.getByText("Cannot read this file as a regular CSV because no row with column names was found. You may need a plugin that can read this format.", { exact: true })).toBeVisible();
  await expect(button("Browse official plugins")).toBeVisible();
  await expect(button("Reading settings")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await tree("Range.csv").press("Enter");
  const range = page.getByRole("dialog", { name: "Range.csv" });
  await expect(range.getByText("Cannot read as a regular CSV. 3행 시간축 열 'Elapsed'의 값이 안전한 수 범위를 넘습니다.", { exact: true })).toBeVisible();
  await button("Reading settings").click();
  const reading = page.getByRole("dialog", { name: "Reading settings" });
  await expect(reading).toContainText("1e20");
  await reading.getByLabel("Horizontal axis").selectOption({ label: "Elapsed" });
  await expectSteadyLayout(reading, () => button("Apply").click());
  await expect(page.getByRole("alert")).toContainText("Elapsed");
  await page.keyboard.press("Escape");
  await tree("Test.csv").click();
  const canvas = page.getByLabel("Graph 1", { exact: true }).filter({ visible: true });
  const timeAxis = page.locator(".series-axis canvas").filter({ visible: true });
  const row = page.getByRole("row", { name: /Voltage/ });
  await expect(row.getByRole("cell")).toHaveText(["1.2", "2.6", "1.4", "2", "2", "2", "2"]);
  const search = page.getByRole("textbox", { name: "Search signals" });
  await expectSteadyLayout(page.locator(".series-constants:visible"), () => search.fill("Voltage"));
  await search.press("Enter");
  const color = (locator) => locator.evaluate((el) => getComputedStyle(el).color);
  const peak = button("Remove VoltagePeak");
  const peakColor = await color(peak);
  expect(peakColor).not.toBe(await color(button("Remove Voltage")));
  expect(await color(page.getByRole("rowheader", { name: "VoltagePeak" }))).toBe(peakColor);
  const marker = button("Signal color: VoltagePeak");
  const peakRow = page.getByRole("rowheader", { name: "VoltagePeak" });
  await marker.click();
  await expect(button("Red")).toHaveAttribute("aria-pressed", "true");
  await button("Teal").press("Enter");
  await expect(button("Teal")).toBeHidden();
  const chosen = await color(marker);
  expect(chosen).not.toBe(peakColor);
  expect(await color(peak)).toBe(chosen);
  expect(await color(peakRow)).toBe(chosen);
  await button("Clear signal search").click();
  await expect(search).toBeFocused();
  const east = page.getByRole("checkbox", { name: "East" });
  await east.check();
  expect(await color(marker)).toBe(chosen);
  expect(await color(peakRow)).toBe(chosen);
  await east.uncheck();
  await marker.click();
  await button("Automatic").click();
  await expect(marker).toHaveCSS("color", peakColor);
  await page.locator(".series-tags").getByText("VoltagePeak", { exact: true }).click();
  await expect(peak).toBeVisible();
  await peak.click();
  await expect(peak).toHaveCount(0);
  const folded = page.getByRole("checkbox", { name: "Hidden constants (1)" });
  const reference = page.getByRole("checkbox", { name: "Reference" });
  await expect(folded).toBeChecked();
  await expect(reference).toHaveCount(0);
  await folded.uncheck();
  await reference.check();
  await page.getByRole("checkbox", { name: "Hide constant signals" }).check();
  await expect(reference).toBeChecked();
  await button("Add graph").click();
  await expect(reference).not.toBeChecked();
  await button("Select signals for graph 2").click();
  await expect(page.getByRole("dialog").getByRole("checkbox", { name: "Reference" })).toBeVisible();
  await page.getByRole("dialog").getByRole("textbox", { name: "Search signals" }).fill("rent CUR");
  await page.getByRole("dialog").getByRole("checkbox", { name: "Current" }).check();
  await page.keyboard.press("Escape");
  await button("Remove Reference").click();
  await expect(folded).toBeChecked();
  await expect(reference).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Current/ }).getByRole("cell")).toHaveText([
    "2.2",
    "3.6",
    "1.4",
    "3",
    "3",
    "3",
    "3",
  ]);
  const rename = name => button("Change display name for " + name);
  const editing = name => page.getByRole("textbox", { name: "Change display name for " + name });
  const height = await canvas.evaluate(el => el.getBoundingClientRect().height);
  await rename("Voltage").dblclick();
  await editing("Voltage").fill("  출력 전압  ");
  expect(await canvas.evaluate(el => el.getBoundingClientRect().height)).toBe(height);
  await editing("Voltage").press("Enter");
  await expect(rename("출력 전압 · Voltage")).toHaveText("출력 전압");
  await expect(page.getByRole("rowheader", { name: "출력 전압" })).toBeVisible();
  await button("Graph 1").click();
  for (const term of ["Voltage", "출력", "전압   vOL"]) {
    await search.fill(term);
    await expect(page.getByRole("checkbox", { name: /출력 전압.*Voltage/ })).toBeChecked();
  }
  await search.clear();
  // Decode the actual clipboard payload without touching the shared OS clipboard.
  await page.evaluate(() => {
    let first = true;
    navigator.clipboard.write = async ([item]) => {
      if (first) {
        first = false;
        await new Promise(resolve => { window.releaseCopy = resolve; });
      }
      const bitmap = await createImageBitmap(await item.getType("image/png"));
      window.graphSize = [bitmap.width, bitmap.height];
      bitmap.close();
    };
  });
  const images = button("Graph images");
  const size = name => page.getByRole("menuitemradio", { name });
  const copy = button("Copy graph 1 as image");
  const dimensions = () => page.evaluate(() => window.graphSize);
  try {
    await images.click();
    await expect(size("1600×900")).toHaveAttribute("aria-checked", "true");
    await size("Custom size").click();
    await page.getByLabel("Width (px)").fill("639");
    await expect(button("Apply")).toBeDisabled();
    await expect(page.getByRole("alert")).toContainText("640");
    await page.getByLabel("Width (px)").fill("901");
    await page.getByLabel("Height (px)").fill("400.5");
    await expect(button("Apply")).toBeDisabled();
    await page.getByLabel("Height (px)").fill("501");
    await button("Apply").click();
    await expectSteadyLayout(page.locator(".series-end button:visible"), () => copy.click());
    await expect(button("Creating image…")).toBeVisible();
    await expect(images).toHaveCount(0);
    await page.evaluate(() => window.releaseCopy());
    await expect.poll(dimensions).toEqual([901, 501]);

    await images.click();
    await size("800×450").click();
    await copy.click();
    await expect.poll(dimensions).toEqual([800, 450]);
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.evaluate(() => { delete window.graphSize; });
    await copy.click();
    await expect.poll(dimensions).toEqual([800, 450]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await images.click();
    await size("Match screen").click();
    await page.evaluate(() => { delete window.graphSize; });
    await button("Copy graph 1 as image").click();
    await expect.poll(() => page.evaluate(() => window.graphSize)).toBeTruthy();
    const [width, height] = await page.evaluate(() => window.graphSize);
    expect(width).toBe(await canvas.evaluate(el => el.clientWidth * 2));
    expect(height).toBeGreaterThan(await canvas.evaluate(el => el.clientHeight * 2));
    await images.click();
    await size("1920×1080").click();
    const view = page.waitForRequest(r => r.url().endsWith("/api/timeseries") && r.postDataJSON().width === 1637);
    await copy.click();
    await view;
    await expect.poll(dimensions).toEqual([1920, 1080]);
    await images.click();
    await page.getByRole("menuitem", { name: "Copy all graphs as image" }).click();
    await expect.poll(dimensions).toEqual([1920, 2016]);

    const changed = async route => {
      if (route.request().postDataJSON().width !== 1637) return route.continue();
      const response = await route.fetch();
      const json = await response.json();
      json.receipt.revision = "changed";
      await route.fulfill({ response, json });
    };
    await page.route("**/api/timeseries", changed);
    await copy.click();
    await expect(page.getByTestId("error")).toContainText("Could not create the graph image");
    await page.unroute("**/api/timeseries", changed);
    await page.evaluate(() => {
      navigator.clipboard.write = async () => { throw new DOMException("Denied", "NotAllowedError"); };
    });
    await button("Graph images").click();
    await page.getByRole("menuitem", { name: "Copy all graphs as image" }).click();
    await expect(page.getByTestId("error")).toContainText("Try saving as PNG");
    await canvas.click({ button: "right" });
    const download = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: "Save as PNG" }).click();
    const saved = await download;
    expect(saved.suggestedFilename()).toBe("Test.csv-graph-1.png");
    const header = new Uint8Array(24);
    let offset = 0;
    for await (const chunk of await saved.createReadStream()) {
      const part = chunk.subarray(0, header.length - offset);
      header.set(part, offset);
      offset += part.length;
    }
    const png = new DataView(header.buffer);
    expect([png.getUint32(16), png.getUint32(20)]).toEqual([1920, 1080]);
  } finally {
    await page.evaluate(() => {
      delete navigator.clipboard.write;
      delete window.graphSize;
    });
  }
  const box = await canvas.boundingBox();
  const point = (x, y) => ({ x: box.x + x, y: box.y + y });
  const center = point(box.width / 2, box.height / 2);
  const request = () =>
    page.waitForRequest(
      (r) => r.url().endsWith("/api/timeseries") && r.postDataJSON().action === "view" && r.postDataJSON().width > 1,
    );
  await page.mouse.move(center.x, center.y);
  const readout = page.locator(".series-readout");
  await expect(readout.getByText("출력 전압", { exact: true })).toBeVisible();
  // Voltage equals the time here, so a value between samples reads the height of the line.
  const time = (await readout.getByText(/^Time /).textContent()).slice(5);
  expect(Number.isInteger(Number(time))).toBe(false);
  await expect(readout.getByText("≈ " + time, { exact: true })).toBeVisible();
  const guides = page.locator(".series-guide:visible");
  await expect(guides).toHaveCount(2);
  const positions = await guides.evaluateAll(lines => lines.map(line => line.getBoundingClientRect().x));
  for (const x of positions) expect(Math.abs(x - center.x)).toBeLessThan(2);
  await page.mouse.move(center.x, box.y - 5);
  await expect(readout).toBeHidden();
  await expect(guides).toHaveCount(0);
  await page.mouse.move(center.x, center.y);
  await rename("출력 전압 · Voltage").press("F2");
  await editing("출력 전압 · Voltage").fill("취소");
  await editing("출력 전압 · Voltage").press("Escape");
  await expect(rename("출력 전압 · Voltage")).toBeFocused();
  await rename("출력 전압 · Voltage").press("Enter");
  await editing("출력 전압 · Voltage").clear();
  await editing("출력 전압 · Voltage").press("Enter");
  await expect(rename("Voltage")).toHaveText("Voltage");
  await page.mouse.move(center.x, center.y);
  const zoom = request();
  await page.mouse.wheel(0, -100);
  const before = (await zoom).postDataJSON();
  expect(before.end - before.start).toBeLessThan(4);
  const pan = request();
  await page.mouse.down();
  await page.mouse.move(center.x + 50, center.y);
  await page.mouse.up();
  expect((await pan).postDataJSON().start).toBeLessThan(before.start);
  await timeAxis.dblclick();
  await page.getByLabel("Start time").fill("x");
  await expectSteadyLayout(page.getByRole("dialog"), () => page.getByLabel("Start time").press("Enter"));
  await expect(page.getByRole("alert")).toContainText("increasing order");
  await page.getByLabel("Start time").fill("200u");
  await page.getByLabel("End time").fill("3");
  const change = request();
  await button("Apply").click();
  const changed = await change;
  expect(changed.postDataJSON().start).toBe(0.0002);
  await (await changed.response()).finished();
  const yAxis = { position: { x: 30, y: box.height / 2 } };
  await canvas.dblclick(yAxis);
  const minimum = page.getByLabel("Minimum value");
  const maximum = page.getByLabel("Maximum value");
  const low = Number(await minimum.inputValue());
  const high = Number(await maximum.inputValue());
  await button("Cancel").click();
  await page.mouse.move(center.x, center.y);
  await page.keyboard.down("Shift");
  await page.mouse.wheel(0, -100);
  await page.keyboard.up("Shift");
  await expect(button("Y fixed")).toBeVisible();
  await expect(button("Y auto")).toBeVisible();
  await timeAxis.dblclick();
  await expect(page.getByLabel("Start time")).toHaveValue("0.0002");
  await expect(page.getByLabel("End time")).toHaveValue("3");
  await button("Cancel").click();
  await canvas.dblclick(yAxis);
  expect(Number(await maximum.inputValue()) - Number(await minimum.inputValue())).toBeCloseTo((high - low) * 0.8);
  await minimum.fill("-2");
  await page.getByLabel("Maximum value").fill("10k");
  await button("Apply").click();
  await expect(button("Y fixed")).toBeVisible();
  const plus = request();
  await canvas.press("+");
  const closer = (await plus).postDataJSON();
  expect(closer.end - closer.start).toBeCloseTo(2.9998 * 0.8);
  expect(closer.start + closer.end).toBeCloseTo(3.0002);
  const minus = request();
  await canvas.press("-");
  expect((await minus).postDataJSON().end).toBeCloseTo(3);
  const home = request();
  await canvas.press("Home");
  expect((await home).postDataJSON().end).toBeGreaterThan(4);
  await button("Y fixed").click();
  await expect(page.getByLabel("Minimum value")).toHaveValue("-2");
  await expect(page.getByLabel("Maximum value")).toHaveValue("10000");
  await button("Cancel").click();
  // Place B within A's hit area, then drag closer to B while both are in reach.
  for (const [letter, offset] of [["A", 0], ["B", 7]]) {
    await button("Cursor " + letter).click();
    await page.mouse.click(center.x + offset, center.y);
    await button("Cursor " + letter).click();
  }
  const a = page.getByText(/^A [0-9]/);
  const original = await a.innerText();
  await page.mouse.move(center.x + 6, center.y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width, center.y);
  await page.mouse.up();
  await expect(a).toHaveText(original);
  await expect(page.getByText("B 4", { exact: true })).toBeVisible();
  // The handles of cursors this close stand side by side, and each moves only its own cursor.
  const cursorTime = letter => page.getByRole("button", { name: new RegExp("^" + letter + " [0-9]") });
  const enter = async (letter, value) => {
    await cursorTime(letter).click();
    await page.getByRole("textbox", { name: "Time of cursor " + letter }).fill(value);
    await page.keyboard.press("Enter");
  };
  await enter("A", "2");
  await expect(cursorTime("A")).toBeFocused();
  await enter("B", "2000m");
  await expect(cursorTime("B")).toHaveText("B 2");
  const interval = button("Zoom to A–B");
  await expect(interval).toBeDisabled();
  const middle = box.x + 96 + (box.width - 118) / 2;
  const second = (box.width - 118) / 4;
  // Pointer positions are whole pixels, so a dragged cursor lands within one of the exact time.
  const at = async letter => Number((await cursorTime(letter).innerText()).slice(2));
  for (const [from, to, times] of [[middle - 10, -second, [1, 2]], [middle, second, [1, 3]]]) {
    await page.mouse.move(from, box.y + 11);
    await page.mouse.down();
    await page.mouse.move(from + to, box.y + box.height / 2);
    await page.mouse.up();
    await expect.poll(() => at("A")).toBeCloseTo(times[0], 1);
    await expect.poll(() => at("B")).toBeCloseTo(times[1], 1);
  }
  await cursorTime("B").click();
  const typed = page.getByRole("textbox", { name: "Time of cursor B" });
  await typed.fill("later");
  await typed.press("Enter");
  await expect(typed).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("alert")).toContainText("Enter a valid time");
  await typed.press("Escape");
  await expect(cursorTime("B")).toHaveText(/^B [23]/);
  await enter("B", "-5");
  await expect(cursorTime("B")).toHaveText("B 0");
  const between = request();
  await interval.click();
  const shown = (await between).postDataJSON();
  expect(shown.start).toBe(0);
  expect(shown.end).toBeCloseTo(1, 1);
  await enter("B", "4");
  const zoomAgain = request();
  await canvas.press("+");
  await zoomAgain;
  const full = request();
  await canvas.dblclick({ position: { x: box.width / 2, y: box.height / 2 } });
  expect((await full).postDataJSON().end).toBeGreaterThan(4);
  for (const [letter, x] of [
    ["A", 0],
    ["B", box.width],
  ]) {
    await button("Cursor " + letter).click();
    await page.mouse.move(center.x, center.y);
    await page.mouse.down();
    await page.mouse.move(box.x + x, center.y);
    await page.mouse.up();
    await button("Cursor " + letter).click();
  }
  await expect(row.getByRole("cell")).toHaveText(["0", "9", "9", "3", "4.358899", "0", "9"]);
  await page.getByText("Current", { exact: true }).filter({ visible: true }).first().dragTo(canvas);
  await expect(page.getByRole("checkbox", { name: "Current" })).toBeChecked();
  const splitter = page.getByRole("separator", { name: "Signal panel width" });
  const originalWidth = Number(await splitter.getAttribute("aria-valuenow"));
  await splitter.press("ArrowRight");
  await expect(splitter).toHaveAttribute("aria-valuenow", String(originalWidth + 20));
  await button("Sort by signal name").click();
  await search.fill("vOL");
  await expect(page.getByText("Found 2", { exact: true })).toBeVisible();
  await button("Hide signals").click();
  await button("Hide measurements").click();
  await expect(page.getByRole("table", { name: "Interval measurements" })).toBeHidden();
  await expect(canvas).toBeVisible();
  await button("Close Test.csv").click();
  await page.getByTestId("folder").filter({ hasText: "signals" }).getByRole("button", { name: "More actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Close folder", exact: true }).click();
  await expect(page.getByTestId("folder").filter({ hasText: "signals" })).toHaveCount(0);
  // Reopen against a held partial snapshot. A cursor at its last sample requires
  // the next exclusive bound, so the Host refuses measurement until completion.
  let ready = false;
  await page.route("**/api/timeseries", async (route) => {
    const body = route.request().postDataJSON();
    if (ready && body.action === "info") {
      const response = await route.fetch();
      const json = await response.json();
      json.groups[0].signals = json.groups[0].signals.filter(s => s.name !== "East");
      json.excluded = [{ name: "East", reason: "text", row: 6 }];
      return route.fulfill({ response, json });
    }
    if (ready || body.action === "view") return route.continue();
    if (body.action === "measure" && body.end > 2)
      return route.fulfill({ status: 400, json: { code: "converting", error: "converting" } });
    const response = await route.fetch();
    if (body.action !== "info") return route.fulfill({ response });
    const json = await response.json();
    json.conversion.state = "partial";
    json.conversion.bytes = Math.floor(json.conversion.size / 2);
    json.groups[0].axis.end = 2;
    await route.fulfill({ response, json });
  });
  await page.keyboard.press("Control+/");
  await page.getByRole("combobox", { name: "Search documents and commands" }).fill(">reopen closed tab");
  await page.getByRole("option", { name: "Reopen closed tab", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Voltage", exact: true })).toBeChecked();
  await expect(search).toHaveValue("vOL");
  await expect(button("Restore file order")).toBeVisible();
  await expect(splitter).toHaveAttribute("aria-valuenow", String(originalWidth + 20));
  await splitter.dblclick();
  await expect(splitter).toHaveAttribute("aria-valuenow", String(originalWidth));
  await button("Clear signal search").click();
  await expect(page.locator(".series-list label").first()).toHaveText("Current");
  await expect(reference).toBeVisible();
  await east.check();
  await expect(button("Remove East")).toBeVisible();
  await button("Cursor B").click();
  const preview = await canvas.boundingBox();
  await page.mouse.move(preview.x + preview.width / 2, preview.y + preview.height / 2);
  await page.mouse.down();
  await page.mouse.move(preview.x + preview.width, preview.y + preview.height / 2);
  await page.mouse.up();
  await expect(row).toContainText("Converting");
  await button("Hide signals").click();
  ready = true;
  await expect(page.getByText("Removed signals: East")).toBeVisible();
  await expect(button("Remove East")).toHaveCount(0);
  await expect(row.getByRole("cell")).toHaveText(["0.6", "2", "1.4", "1.5", "1.581139", "1", "2"]);
  await expect(button("Show signals")).toBeVisible();
  await button("Show signals").click();
  await expect(folded).toBeChecked();
  await expect(reference).toHaveCount(0);
  await images.click();
  await expect(size("1920×1080")).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");

  // Opened files left conversions in the Host cache; Settings reads and clears them without a confirmation.
  const settings = page.getByTestId("settings-dialog");
  await button("Settings").click();
  await settings.getByRole("button", { name: "Saving & recovery", exact: true }).click();
  const usage = settings.getByTestId("timeseries-cache-usage");
  await expect(usage).toHaveText(/^[\d.]+ (kB|MB) \/ [\d.]+ GB$/);
  const used = await usage.textContent();
  expect(used.startsWith("0 kB")).toBe(false);
  await settings.getByTestId("timeseries-cache").getByRole("button", { name: "Clear", exact: true }).click();
  await expect(usage).not.toHaveText(used);
  await expect(usage).toHaveText(/^0 kB \/ /);
}
