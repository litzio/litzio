async (page, { expect, openFolderPicker, htmlPreviewFixture, screenshots }) => {
  await openFolderPicker(page);
  await page.getByTestId("folder-path").fill(htmlPreviewFixture.folder);
  await page.getByTestId("folder-open").click();
  const report = page.frameLocator('iframe[title="converter-report.html"]');
  const wiring = page.frameLocator('iframe[title="wiring.html"]');
  const reportTab = page.getByRole("tab", { name: "converter-report.html", exact: true });
  await page.getByRole("treeitem", { name: "converter-report.html", exact: true }).click();
  await expect(report.getByRole("heading", { name: "Converter validation", exact: true })).toBeVisible();
  const boundary = await report.locator("body").evaluate((_body, appOrigin) => {
    let parentAccessible = true;
    try { void parent.document.body; } catch { parentAccessible = false; }
    return { parentAccessible, foreignOrigin: location.origin !== appOrigin, node: typeof window.require, bridge: typeof window.litzioDesktop };
  }, page.url().split("/").slice(0, 3).join("/"));
  expect(boundary).toEqual({ parentAccessible: false, foreignOrigin: true, node: "undefined", bridge: "undefined" });
  await report.getByRole("tab", { name: "Test method" }).click();
  await expect(report.getByRole("heading", { name: "Test method" })).toBeVisible();
  await report.getByText("Measurement notes").click();
  await expect(report.getByText(/Input voltage was held/)).toBeVisible();
  await reportTab.click();
  await page.keyboard.press("Control+Slash");
  await page.getByRole("combobox").fill("wiring.html");
  await page.getByRole("option", { name: /wiring.html/ }).click();
  await expect(wiring.getByRole("img", { name: "Converter bench connections" })).toBeVisible();
  await expect.poll(() => wiring.locator("img").evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  await expect(wiring.locator("body")).toHaveCSS("background-color", "rgb(239, 243, 248)");
  await reportTab.click();
  await expect(report.getByRole("heading", { name: "Test method" })).toBeVisible();
  await expect(report.getByText(/Input voltage was held/)).toBeVisible();
  htmlPreviewFixture.change();
  await expect(report.getByRole("heading", { name: "Updated converter validation" })).toBeVisible();
  await expect(report.getByRole("heading", { name: "Test method" })).toBeVisible();
  await expect(report.getByText(/Input voltage was held/)).toBeHidden();
  await page.getByRole("button", { name: "File actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "View full screen", exact: true }).click();
  await expect(page.locator(".app-shell")).toHaveClass(/app-shell--fullscreen/);
  await expect(report.getByRole("heading", { name: "Test method" })).toBeVisible();
  await page.getByRole("button", { name: /Exit full screen/ }).click();
  await expect(page.locator(".app-shell")).not.toHaveClass(/app-shell--fullscreen/);
  await page.mouse.move(20, 90);
  await page.getByRole("button", { name: "File actions", exact: true }).press("Enter");
  const popup = page.context().waitForEvent("page");
  await page.getByRole("menuitem", { name: "Open in browser", exact: true }).click();
  const external = await popup;
  try { await expect(external.getByRole("heading", { name: "Updated converter validation" })).toBeVisible(); }
  finally { await external.close(); }
  if (screenshots) {
    await report.getByRole("tab", { name: "Efficiency" }).click();
    await expect(report.locator("body")).toHaveAttribute("data-chart", "true");
    await report.locator("body").evaluate(async () => { await document.fonts.ready; await document.fonts.load('600 24px "DM Sans"'); });
    for (const width of [1920, 1440]) {
      await page.setViewportSize({ width, height: width === 1920 ? 1080 : 900 });
      for (const theme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme: theme });
        const mode = page.getByRole("button", { name: /^Color mode:/ });
        if (await page.locator("html").getAttribute("data-theme") !== theme) await mode.click();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await page.mouse.move(width - 40, 64);
        await page.screenshot({ path: `tmp/2115-html-preview/browser-${width}-${theme}.png` });
      }
    }
    await page.getByRole("tab", { name: "wiring.html", exact: true }).click();
    await page.screenshot({ path: "tmp/2115-html-preview/browser-relative-assets.png" });
  }
}
