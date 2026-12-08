// Capture-only scenario for spike #2296.
async (page, { assistantFixture, brand, expect, openFolderPicker }) => {
  const sep = assistantFixture.document.includes("\\") ? "\\" : "/";
  const root = [...assistantFixture.document.split(sep).slice(0, -2), "자료 모음"].join(sep);
  const origin = page.url().split("/").slice(0, 3).join("/");
  const ready = () => page.locator('[data-testid="status"][data-operation="ready"]').waitFor({ state: "attached" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(prefix => localStorage.setItem(prefix + ".uiLanguage", "ko"), brand.storagePrefix);
  await page.reload();
  await ready();
  await openFolderPicker(page, "ko");
  await page.getByTestId("folder-path").fill(root + sep);
  await page.getByTestId("folder-open").click();

  const explorer = page.getByTestId("sidebar");
  const section = explorer.getByTestId("folder").filter({ has: page.getByRole("tree", { name: "자료 모음", exact: true }) });
  const row = name => section.getByRole("treeitem", { name, exact: true });
  await row("회의록.md").click();
  await expect(row("회의록.md")).toHaveAttribute("aria-current", "page");
  const starterTab = page.locator('.document-tab-close[aria-label*="technical-document.md"]');
  if (await starterTab.count()) await starterTab.click();

  for (const theme of ["light", "dark"]) {
    await page.evaluate(({ prefix, theme }) => localStorage.setItem(prefix + ".theme", theme), { prefix: brand.storagePrefix, theme });
    for (const variant of ["none", "a", "b", "c"]) {
      await page.goto(`${origin}/?explorer-cues=${variant}`);
      await ready();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(explorer.getByRole("heading", { name: "탐색기" })).toBeVisible();
      await expect(row("회의록.md")).toHaveAttribute("aria-current", "page");
      for (const name of ["기록", "지난 자료", "원본"]) {
        const folder = row(name);
        if (await folder.getAttribute("aria-expanded") === "false") await folder.click();
        await expect(folder).toHaveAttribute("aria-expanded", "true");
      }
      await expect(row("원본 사진.jpg")).toBeVisible();
      await row("회의록.md").focus();
      await page.evaluate(() => document.activeElement.blur());
      await page.mouse.move(1300, 865);
      await page.evaluate(async () => {
        await document.fonts.ready;
        document.querySelector(".sidebar-tree").scrollTop = 0;
        // Keep the synthetic file name in the title strip and omit its machine-dependent ancestors.
        document.querySelectorAll(".document-path-folder").forEach(element => element.remove());
        for (const element of document.querySelectorAll("[title]")) {
          if (/^[A-Za-z]:[\\/]|^[/\\]{1,2}/.test(element.title)) element.removeAttribute("title");
        }
      });
      const path = `spikes/2296-explorer-file-cues/captures/${theme}-${variant}`;
      await page.screenshot({ path: path + ".png", animations: "disabled" });
      await explorer.screenshot({ path: path + "-explorer.png", animations: "disabled" });
    }
  }
}
