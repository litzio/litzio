async (page, { expect, pluginFixture, screenshots }) => {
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
  const run = page.getByRole("button", { name: "시뮬레이션 실행", exact: true });
  const box = async locator => (await locator.boundingBox()).x;

  if (screenshots) {
    await bar.locator("[data-open-settings]").click();
    await page.getByTestId("ui-language").selectOption("ko");
    await page.getByTestId("theme").selectOption("light");
    await page.locator('[data-tab-id="settings"] .document-tab-close').click();
    await expect(page.locator("html")).toHaveAttribute("lang", "ko");
  }

  await bar.getByRole("button", { name: "회로", exact: true }).click();
  await expect(bar.getByRole("button", { name: "파형", exact: true })).toHaveCount(0);
  await page.keyboard.press("Control+/");
  await page.getByRole("combobox").fill(">fixture.circuit");
  await expect(page.getByRole("option", { name: /fixture\.circuit: 파형/ })).toBeVisible();
  await page.keyboard.press("Escape");
  if (screenshots) {
    await expect(openWaveform).toBeVisible();
    await page.mouse.move(0, 0);
    await page.screenshot({ path: "tmp/plugin-multi-screens-1440-before.png" });
  }
  await openWaveform.click();
  await expect(page.getByText("측정값 없음", { exact: true })).toBeVisible();
  expect(await box(tab("파형"))).toBeGreaterThan(await box(tab("회로")));
  await run.click();
  await expect(page.getByText("5 V", { exact: true })).toBeVisible();
  await openWaveform.click();
  await expect(tab("파형")).toHaveAttribute("aria-selected", "true");
  expect(await box(tab("파형"))).toBeGreaterThan(await box(tab("회로")));

  await tab("회로").click();
  await page.keyboard.press("Control+/");
  await page.getByRole("combobox").fill(">fixture.circuit");
  await page.getByRole("option", { name: /fixture\.circuit: 파형/ }).click();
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

  await tab("파형").locator("..").locator(".document-tab-close").click();
  await expect(tab("파형")).toHaveCount(0);
  await run.click();
  await expect(page.getByText("실행 2회 완료", { exact: true })).toBeVisible();

  if (screenshots) {
    await page.setViewportSize({ width: 640, height: 900 });
    await page.evaluate(() => document.documentElement.dataset.theme = "dark");
    await openWaveform.click();
    await expect(page.getByText("10 V", { exact: true })).toBeVisible();
    await expect(run).toBeHidden();
    await page.mouse.move(0, 0);
    await page.screenshot({ path: "tmp/plugin-multi-screens-640-dark.png" });
  }
}
