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
  await expect(page.getByRole("dialog", { name: "Notes.csv" })).toContainText("File information");
  await page.keyboard.press("Escape");
  await tree("Test.csv").click();
  const canvas = page.getByLabel("Graph 1", { exact: true }).filter({ visible: true });
  const row = page.getByRole("row", { name: /Voltage/ });
  await expect(row.getByRole("cell")).toHaveText(["1", "3", "2", "2", "2", "2", "2"]);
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
  await page.getByRole("dialog").getByRole("checkbox", { name: "Current" }).check();
  await page.keyboard.press("Escape");
  await button("Remove Reference").click();
  await expect(folded).toBeChecked();
  await expect(reference).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Current/ }).getByRole("cell")).toHaveText([
    "2",
    "4",
    "2",
    "3",
    "3",
    "3",
    "3",
  ]);
  const box = await canvas.boundingBox();
  const point = (x, y) => ({ x: box.x + x, y: box.y + y });
  const center = point(box.width / 2, box.height / 2);
  const request = () =>
    page.waitForRequest(
      (r) => r.url().endsWith("/api/timeseries") && r.postDataJSON().action === "view" && r.postDataJSON().width > 1,
    );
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
  await canvas.dblclick({ position: { x: box.width / 2, y: box.height - 10 } });
  await page.getByLabel("Start time").fill("1");
  await page.getByLabel("End time").fill("3");
  const change = request();
  await button("Apply").click();
  expect((await change).postDataJSON().start).toBe(1);
  await canvas.dblclick({ position: { x: 30, y: box.height / 2 } });
  await page.getByLabel("Minimum value").fill("-2");
  await page.getByLabel("Maximum value").fill("10");
  await button("Apply").click();
  await expect(button("Y fixed")).toBeVisible();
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
  await button("Hide signals").click();
  await button("Hide measurements").click();
  await expect(page.getByRole("table", { name: "Interval measurements" })).toBeHidden();
  await expect(canvas).toBeVisible();
  await button("Close Test.csv").click();
  // Reopen against a held partial snapshot. A cursor at its last sample requires
  // the next exclusive bound, so the Host refuses measurement until completion.
  let ready = false;
  await page.route("**/api/timeseries", async (route) => {
    const body = route.request().postDataJSON();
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
  await expect(page.getByRole("checkbox", { name: "Voltage" })).toBeChecked();
  await expect(reference).toBeVisible();
  await button("Cursor B").click();
  const preview = await canvas.boundingBox();
  await page.mouse.move(preview.x + preview.width / 2, preview.y + preview.height / 2);
  await page.mouse.down();
  await page.mouse.move(preview.x + preview.width, preview.y + preview.height / 2);
  await page.mouse.up();
  await expect(row).toContainText("Converting");
  await button("Hide signals").click();
  ready = true;
  await expect(row.getByRole("cell")).toHaveText(["1", "2", "1", "1.5", "1.581139", "1", "2"]);
  await expect(button("Show signals")).toBeVisible();
  await button("Show signals").click();
  await expect(folded).toBeChecked();
  await expect(reference).toHaveCount(0);
}
