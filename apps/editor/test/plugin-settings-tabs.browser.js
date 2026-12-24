async (page, { expect, closeSettingsDialog, screenshots, pluginFixture, openPath }) => {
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
    await page.getByRole("button", { name: "설정", exact: true }).click();
    await page.getByRole("button", { name: "플러그인", exact: true }).click();
    const capture = async name => {
      await page.mouse.move(0, 0);
      await page.screenshot({ path: `tmp/plugin-settings-2194/after-${name}.png`,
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
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Plugins", exact: true }).click();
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
  await panel.getByRole("button", { name: "Install Official fixture", exact: true }).click();
  const [install] = await Promise.all([
    page.waitForResponse(response => response.url().includes("/api/plugins?observationId=") &&
      response.request().method() === "POST" && response.request().postDataJSON()?.action === "install"),
    page.getByRole("dialog").getByRole("button", { name: "Trust and install", exact: true }).click(),
  ]);
  const result = await install.json();
  expect(result.receipt?.outcome, JSON.stringify(result)).toBe("success");
  await expect(panel.getByText("Installed", { exact: true })).toBeVisible();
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
  await page.getByRole("button", { name: "Official fixture settings" }).click();
  const settings = page.getByRole("dialog", { name: "Official fixture", exact: true });
  await expect(settings).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();
  await closeSettingsDialog(page);
  await expect(page.getByTestId("activity-bar").getByRole("button", { name: /Official fixture/ })).toHaveCount(0);
  await page.keyboard.press("Control+/");
  await page.getByRole("combobox").fill(">fixture.official");
  await expect(page.getByRole("option", { name: /fixture\.official/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await manage({ action: "unregister", id: "fixture.official" });
}
