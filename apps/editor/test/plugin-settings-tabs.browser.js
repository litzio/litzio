async (page, { expect, screenshots, pluginFixture, openPath }) => {
  const manage = async body => {
    const result = await page.evaluate(async body => {
      const response = await fetch("/api/plugins", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      return response.json();
    }, body);
    expect(result.receipt.outcome, JSON.stringify(result)).toBe("success");
    return result;
  };
  if (screenshots) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPath(page, pluginFixture.document);
    await page.evaluate(() => localStorage.setItem("litzio.uiLanguage", "ko"));
    await page.reload();
    await expect(page.getByTestId("sidebar").getByTestId("folder")).toBeVisible();
    await page.getByRole("button", { name: "플러그인", exact: true }).click();
    const capture = async name => {
      await page.mouse.move(0, 0);
      await page.screenshot({ path: `tmp/shots/fixture-${name}.png`,
        mask: [page.locator(".activity-bar-status, .document-path, .sidebar-folder-name, .document-start-folder-path")],
        maskColor: await page.getByTestId("activity-bar").evaluate(bar => getComputedStyle(bar).backgroundColor) });
    };
    await capture("installed-1440-light");
    await page.getByRole("tab", { name: "공식 배포처", exact: true }).click();
    await expect(page.getByRole("region", { name: "문서 가져오기", exact: true })).toBeVisible();
    await capture("official-1440-light");
    await page.setViewportSize({ width: 1920, height: 1080 });
    await capture("official-1920-light");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    await capture("official-1440-dark");
    await page.setViewportSize({ width: 1920, height: 1080 });
    await capture("official-1920-dark");
    await page.setViewportSize({ width: 640, height: 900 });
    await capture("official-640-dark");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
    await page.getByRole("tab", { name: "기타 배포처", exact: true }).click();
    await capture("other-1440-light");
    return;
  }

  // Simulate the Web Crypto API on non-loopback HTTP. The scenario fixture closes
  // this page during teardown, which also removes its page-scoped init script.
  await page.addInitScript(() => {
    Object.defineProperty(Crypto.prototype, "randomUUID", { value: undefined });
  });
  await page.reload();
  expect(await page.evaluate(() => typeof crypto.randomUUID)).toBe("undefined");

  const { directory: input, source: to } = pluginFixture.catalog;
  await manage({ action: "publish", input, to });
  // Hold one version's about response while a second selection loads. The extra
  // catalog rows are display-only. Installation below uses the real fixture.
  let release, started = false;
  const gate = new Promise(resolve => { release = resolve; });
  let reads = 0, failures = 0;
  await page.route("**/api/plugins", async route => {
    const data = route.request().postDataJSON();
    if (data?.action === "source-show") {
      const response = await route.fetch();
      const json = await response.json();
      const item = json.plugins[0];
      json.plugins.push({ ...item, extensions: [".blf"], id: "fixture.reader", name: "Reader", description: "Measurements" },
        { ...item, extensions: undefined, id: "fixture.old", name: "Old source" });
      return route.fulfill({ response, json });
    }
    if (data?.action !== "about" || !data.source) return route.continue();
    const { id, source: sourceId, sha256 } = data;
    if (id === "fixture.official") { ++reads; return route.continue(); }
    if (id === "fixture.old" && !failures++) return route.fulfill({ json: { receipt: { outcome: "failure" } } });
    if (id === "fixture.reader") { started = true; await gate; }
    const usage = { screens: [], fileActions: [], settings: [], secrets: [],
      timeseriesReaders: [{ operation: "read", title: "Log", extensions: [".blf", ".csv"], definitionExtension: ".dbc" }] };
    const intro = { summary: "<b>Read signals</b>", features: ["Plot"], notes: [], images: [
      { caption: "Overview", mime: "image/png", base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=" },
    ] };
    return route.fulfill({ json: { id, sourceId, sha256, receipt: { outcome: "success" },
      about: id === "fixture.old" ? null : { formatVersion: 1, id, usage, intro } } });
  });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const shortcut = page.getByTestId("settings-dialog").getByRole("button", { name: "Manage plugins", exact: true });
  await expect(shortcut).not.toHaveAttribute("aria-current", "page");
  await shortcut.click();
  await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
  const manager = page.getByRole("tab", { name: "Plugins", exact: true });
  await expect(manager).toHaveAttribute("aria-selected", "true");
  const installed = page.getByRole("tab", { name: "Installed plugins", exact: true });
  const official = page.getByRole("tab", { name: "Official source", exact: true });
  const other = page.getByRole("tab", { name: "Other sources", exact: true });
  const add = page.getByRole("button", { name: "More ways to add", exact: true });
  await expect(installed).toHaveAttribute("aria-selected", "true");
  await expect(add).toBeHidden();
  await page.getByRole("button", { name: "Browse official plugins", exact: true }).click();
  await expect(official).toHaveAttribute("aria-selected", "true");
  await expect(official).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(other).toBeFocused();
  await other.press("Enter");
  await expect(add).toBeVisible();
  await official.click();
  await expect(add).toBeHidden();
  const panel = page.getByRole("tabpanel", { name: "Official source", exact: true });
  await expect(panel.getByRole("button", { name: /Add source|Publish/ })).toHaveCount(0);
  const heading = page.getByRole("heading", { name: "Official fixture", exact: true });
  await expect(heading.locator("svg.lucide-wrench")).toBeVisible();
  await expect(panel.getByText("How to use")).toBeVisible();
  const search = panel.getByRole("searchbox", { name: "Find plugins" });
  await search.fill(".BLF");
  await expect.poll(() => started).toBe(true);
  await expect(panel.getByRole("region", { name: "Reader" })).toHaveCount(1);
  await search.fill("");
  await search.press("ArrowDown");
  await expect(search).toBeFocused();
  await expect(panel.getByText("Could not load plugin information.")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Install Old source" })).toBeEnabled();
  await panel.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => failures).toBe(2);
  const late = page.waitForResponse(response => response.url().endsWith("/api/plugins") &&
    response.request().method() === "POST" && response.request().postDataJSON()?.id === "fixture.reader");
  release();
  await (await late).finished();
  await expect(panel.getByText("<b>Read signals</b>")).toHaveCount(0);
  const old = panel.getByRole("button", { name: "Old source", exact: true });
  await expect(panel.getByRole("article", { name: "Old source" })).toBeVisible();
  await old.press("ArrowDown");
  await expect(panel.getByRole("button", { name: "Reader", exact: true })).toBeFocused();
  await expect(panel.getByText("<b>Read signals</b>")).toBeVisible();
  await expect(panel.getByText(/Click a .blf file/)).toBeVisible();
  await expect(panel.getByText(/Right-click a .csv file.*Time series viewer → Log/)).toBeVisible();
  await expect(panel.getByText(/.dbc definition file/)).toBeVisible();
  const zoom = panel.getByRole("button", { name: "Enlarge Overview" });
  const image = page.getByRole("dialog", { name: "Overview" });
  await zoom.click();
  await expect(image).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(image).toBeHidden();
  await zoom.click();
  await page.mouse.click(5, 5);
  await expect(image).toBeHidden();
  await search.fill("official");
  await expect(heading).toBeVisible();
  await expect(panel.getByText("How to use")).toBeVisible();
  expect(reads).toBe(1);
  const trigger = panel.getByRole("button", { name: "Install Official fixture", exact: true });
  await trigger.click();
  const trust = panel.getByRole("region", { name: "Confirm installation" });
  await trust.getByRole("button", { name: "Cancel" }).click();
  await expect(trigger).toBeFocused();
  await trigger.click();
  const [install] = await Promise.all([
    page.waitForResponse(response => response.url().includes("/api/plugins?observationId=") &&
      response.request().method() === "POST" && response.request().postDataJSON()?.action === "install"),
    trust.getByRole("button", { name: "Trust and install", exact: true }).click(),
  ]);
  const result = await install.json();
  expect(result.receipt?.outcome, JSON.stringify(result)).toBe("success");
  await expect(panel.getByText("Installed", { exact: true })).toBeVisible();
  const start = panel.getByText("Installed. Here’s how to get started.");
  await expect(start).toBeVisible();
  await page.getByTestId("activity-bar").getByRole("button", { name: "Workflows", exact: true }).click();
  await expect(start).toBeHidden();
  await page.getByTestId("activity-bar").getByRole("button", { name: "Plugins", exact: true }).click();
  await expect(manager).toHaveCount(1);
  await expect(search).toHaveValue("official");
  await expect(start).toBeVisible();
  await page.getByRole("button", { name: "Close Workflows", exact: true }).click();
  await installed.click();
  await expect(page.getByRole("region", { name: "Official fixture", exact: true }).getByText(/Official source/)).toBeVisible();
  await expect(heading.locator("svg.lucide-wrench")).toBeVisible();
  const toggle = page.getByRole("switch", { name: "Enable Official fixture" });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeEnabled();
  await expect(page.getByRole("region", { name: "Official fixture", exact: true }).getByText("Running", { exact: true })).toBeVisible();
  const settings = page.getByRole("article", { name: "Official fixture", exact: true });
  await expect(settings.getByText("Get started")).toBeVisible();
  await expect(settings.getByRole("button", { name: "Open", exact: true })).toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });
  await page.getByRole("button", { name: "Close Plugins", exact: true }).click();
  await expect(manager).toHaveCount(0);
  await expect(page.getByTestId("activity-bar").getByRole("button", { name: /Official fixture/ })).toHaveCount(0);
  await page.keyboard.press("Control+/");
  await page.getByRole("combobox").fill(">fixture.official");
  await expect(page.getByRole("option", { name: /fixture\.official/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await manage({ action: "unregister", id: "fixture.official" });
}
