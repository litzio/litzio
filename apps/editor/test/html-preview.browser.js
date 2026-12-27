async (page, { expectChildErrors, expect, openFolderPicker, htmlPreviewFixture, screenshots }) => {
  await openFolderPicker(page);
  await page.getByTestId("folder-path").fill(htmlPreviewFixture.folder);
  await page.getByTestId("folder-open").click();
  const report = page.frameLocator('iframe[title="converter-report.html"]');
  const wiring = page.frameLocator('iframe[title="wiring.html"]');
  const appUrl = page.url();
  const appOrigin = appUrl.split("/").slice(0, 3).join("/");
  const reportTab = page.getByRole("tab", { name: "converter-report.html", exact: true });
  // Preview renewal timers start with the tab, so the clock can stand in for an expired scope later.
  await page.clock.install();
  await page.getByRole("treeitem", { name: "converter-report.html", exact: true }).click();
  await expect(report.getByRole("heading", { name: "Converter validation", exact: true })).toBeVisible();
  const boundary = await report.locator("body").evaluate((_body, appOrigin) => {
    let parentAccessible = true;
    try { void parent.document.body; } catch { parentAccessible = false; }
    return { parentAccessible, foreignOrigin: location.origin !== appOrigin, node: typeof window.require, bridge: typeof window.litzioDesktop };
  }, appOrigin);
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
  await expect(wiring.locator("body")).toHaveAttribute("data-local-data", "Local JSON");
  expect(await wiring.locator("main").evaluate(async () =>
    (await document.fonts.load('20px PreviewFixture')).some(face => face.status === "loaded"))).toBe(true);
  const wiringUrl = await page.locator('iframe[title="wiring.html"]').getAttribute("src");
  const reportUrl = await page.locator('iframe[title="converter-report.html"]').getAttribute("src");
  const reportOrigin = reportUrl.split("/").slice(0, 3).join("/");
  const host = await page.request.get(appOrigin + "/api/host-capabilities", { headers: { Origin: reportOrigin, Connection: "close" } });
  expect(host.status()).toBe(403);
  await reportTab.click();
  expect(await report.locator("body").evaluate(async (_body, { appOrigin, wiringUrl }) => {
    let navigationBlocked = false;
    try { top.location = appOrigin + "/?preview-navigation-test"; } catch (error) { navigationBlocked = error.name === "SecurityError"; }
    const rejected = url => fetch(url).then(() => false, error => error instanceof TypeError);
    const workerScriptAvailable = (await fetch('./worker.js')).ok;
    let registrationBlocked = false;
    if (navigator.serviceWorker) {
      try {
        const registration = await navigator.serviceWorker.register("./worker.js");
        await registration.unregister();
      } catch { registrationBlocked = true; }
    } else registrationBlocked = true;
    return { navigationBlocked, hostBlocked: await fetch(appOrigin + "/api/host-capabilities").then(response => response.status === 403, error => error instanceof TypeError),
      foreignBlocked: await rejected(wiringUrl), registrationBlocked, workerScriptAvailable };
  }, { appOrigin, wiringUrl })).toEqual({ navigationBlocked: true, hostBlocked: true, foreignBlocked: true, registrationBlocked: true, workerScriptAvailable: true });
  expect(page.url()).toBe(appUrl);
  await expect(report.getByRole("heading", { name: "Test method" })).toBeVisible();
  await expect(report.getByText(/Input voltage was held/)).toBeVisible();
  htmlPreviewFixture.change();
  await expect(report.getByRole("heading", { name: "Updated converter validation" })).toBeVisible();
  await expect(report.getByRole("heading", { name: "Test method" })).toBeVisible();
  await expect(report.getByText(/Input voltage was held/)).toBeHidden();
  const titleActions = page.locator(".top-bar-container");
  const enterFullscreen = titleActions.getByRole("button", { name: "Full screen", exact: true });
  await expect(enterFullscreen).toHaveAttribute("aria-pressed", "false");
  await enterFullscreen.click();
  await expect(page.locator(".app-shell")).toHaveClass(/app-shell--fullscreen/);
  await expect(report.getByRole("heading", { name: "Test method" })).toBeVisible();
  const exitFullscreen = titleActions.getByRole("button", { name: "Exit full screen", exact: true });
  await expect(exitFullscreen).toHaveAttribute("aria-pressed", "true");
  await exitFullscreen.click();
  await expect(page.locator(".app-shell")).not.toHaveClass(/app-shell--fullscreen/);
  await expect(enterFullscreen).toHaveAttribute("aria-pressed", "false");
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
  // Favorites do not own an open HTML tab (#2662): absorbing or removing its folder keeps the tab and its scope.
  await reportTab.click();
  const reportFrame = page.locator('iframe[title="converter-report.html"]');
  const scoped = await reportFrame.getAttribute("src");
  const separator = htmlPreviewFixture.folder.includes("\\") ? "\\" : "/";
  await openFolderPicker(page);
  await page.getByTestId("folder-path").fill(htmlPreviewFixture.folder.slice(0, htmlPreviewFixture.folder.lastIndexOf(separator)));
  await page.getByTestId("folder-open").click();
  const parentSection = page.getByTestId("folder").filter({ has: page.getByRole("treeitem", { name: "html-preview", exact: true }) });
  await expect(page.getByTestId("folder")).toHaveCount(1);
  await expect(parentSection).toHaveCount(1);
  await expect(reportFrame).toHaveAttribute("src", scoped);
  await parentSection.getByRole("button", { name: "More actions", exact: true }).first().click();
  await page.getByRole("menuitem", { name: "Close folder", exact: true }).click();
  await expect(page.getByTestId("folder")).toHaveCount(0);
  await expect(reportFrame).toHaveAttribute("src", scoped);
  await expect(report.getByRole("heading", { name: "Updated converter validation" })).toBeVisible();
  expect(await report.locator("body").evaluate(async () => (await fetch("./data.json")).status)).toBe(200);
  // Outside every favorite, the entry file is checked when the window becomes active again.
  htmlPreviewFixture.change("Validation after removal");
  await expect.poll(async () => {
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    return report.getByRole("heading", { name: "Validation after removal" }).isVisible();
  }).toBe(true);
  await page.getByRole("button", { name: "File actions", exact: true }).press("Enter");
  await page.getByRole("menuitem", { name: "Reload", exact: true }).click();
  await expect(report.getByRole("heading", { name: "Validation after removal" })).toBeVisible();
  await page.getByRole("button", { name: "File actions", exact: true }).press("Enter");
  const removedPopup = page.context().waitForEvent("page");
  await page.getByRole("menuitem", { name: "Open in browser", exact: true }).click();
  const removedExternal = await removedPopup;
  try { await expect(removedExternal.getByRole("heading", { name: "Validation after removal" })).toBeVisible(); }
  finally { await removedExternal.close(); }
  // An expired scope is reopened for the same file by the next renewal.
  await page.evaluate(id => fetch("/api/html-preview", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }),
    scoped.split("//")[1].split(".")[0]);
  await page.clock.fastForward(5 * 60_000);
  await expect(reportFrame).not.toHaveAttribute("src", scoped);
  await expect(report.getByRole("heading", { name: "Validation after removal" })).toBeVisible();
  const renewed = await reportFrame.getAttribute("src");
  await page.getByRole("button", { name: "Close converter-report.html", exact: true }).click();
  await expect(reportFrame).toHaveCount(0);
  const released = await page.context().newPage();
  try {
    expectChildErrors(released, renewed);
    const response = released.waitForEvent("response", response => response.url() === renewed);
    await released.goto(renewed).catch(() => { /* An empty 404 becomes a browser error page. */ });
    expect((await response).status()).toBe(404);
  }
  finally { await released.close(); }
  await page.keyboard.press("Control+/");
  await page.getByRole("combobox", { name: "Search documents and commands" }).fill(">reopen closed tab");
  await page.getByRole("option", { name: "Reopen closed tab", exact: true }).click();
  await expect(report.getByRole("heading", { name: "Validation after removal" })).toBeVisible();
  await expect(reportFrame).not.toHaveAttribute("src", renewed);
  // Simulate a delivered file without writing to a drive root or accessing a real share.
  await page.route("**/api/html-preview", route => route.request().method() === "POST" ? route.abort() : route.continue());
  const rootFiles = ["C:\\root-report.html", "\\\\server\\share\\root-report.html", "/root-report.html"];
  for (const [index, path] of rootFiles.entries()) {
    // Switching tasks clears the previous error so the same cause can be announced again.
    if (index > 0) {
      const next = index === 1 ? page.getByRole("tab", { name: "wiring.html", exact: true }) : reportTab;
      await next.click();
      await expect(next).toHaveAttribute("aria-selected", "true");
    }
    await page.route("**/api/open-file?*openTake=1", route => route.fulfill({ json: {
      openFiles: [{ path, kind: "file", beside: false }],
    } }), { times: 1 });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const notice = page.locator(".notification-auto");
    await expect(notice.getByText("Move the HTML file into a folder, then open it again.", { exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "root-report.html", exact: true })).toHaveCount(0);
    await notice.getByRole("button", { name: "Dismiss error", exact: true }).click();
  }
}
