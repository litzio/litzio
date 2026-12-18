async (page, { activeDocument, expect, fileActionsRoot, openFolderPicker, screenshots }) => {
  const root = fileActionsRoot;
  const separator = root.includes("\\") ? "\\" : "/";
  const tab = name => page.getByRole("tab", { name, exact: true });
  const row = name => page.getByRole("treeitem", { name, exact: true });
  await openFolderPicker(page);
  await page.getByTestId("folder-path").fill(root);
  await page.getByTestId("folder-open").click();

  await row("a.md").click();
  await expect(tab("a.md")).toHaveAttribute("aria-selected", "true");
  await page.getByTestId("view-visual").click();
  const editor = activeDocument(page).locator(".tiptap[contenteditable='true']");
  await editor.press("Control+End");
  await expect(editor).toBeFocused();
  await page.keyboard.insertText(" Unsaved work.");
  await expect(editor).toContainText("Unsaved work.");
  await tab("a.md, Unsaved changes").click({ button: "right" });
  const disabled = page.getByRole("menuitem", { name: "Save as…", exact: true });
  await expect(disabled).toHaveAttribute("aria-disabled", "true");
  await disabled.hover();
  await expect(page.getByText("Save your changes before using Save as. To preserve the original, make a copy before editing.", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await disabled.waitFor({ state: "hidden" });

  const dialog = page.getByRole("dialog", { name: "Save as…", exact: true });
  const location = dialog.getByTestId("new-file-directory");
  await row("foreign.md").click();
  await tab("foreign.md").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Save as…", exact: true }).click();
  await expect(location).toHaveValue(root);
  await expect(location).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });

  const original = tab("ref.md");
  await row("ref.md").click();
  await expect(original).toHaveAttribute("aria-selected", "true");
  await row("nested").press("ArrowRight");
  if (screenshots) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Appearance & language", exact: true }).click();
    await page.getByTestId("ui-language").selectOption("ko");
    for (const theme of ["light", "dark"]) {
      const html = page.locator("html");
      if (await html.getAttribute("data-theme") !== theme) await page.getByRole("button", { name: /^색상 모드:/ }).click();
      await expect(html).toHaveAttribute("data-theme", theme);
      await original.click();
      await original.click({ button: "right" });
      const item = page.getByRole("menuitem", { name: "다른 이름으로 저장…", exact: true });
      await expect(item).toBeVisible();
      await page.screenshot({ path: `tmp/save-as-evidence/menu-1440-ko-${theme}.png` });
      await item.click();
      const form = page.getByRole("dialog", { name: "다른 이름으로 저장…", exact: true });
      await expect(form.getByTestId("new-file-name")).toHaveValue("ref (사본).md");
      await page.screenshot({ path: `tmp/save-as-evidence/form-1440-ko-${theme}.png` });
      await form.getByRole("button", { name: "취소", exact: true }).click();
      await form.waitFor({ state: "hidden" });
    }
    await tab("설정").click();
    await page.getByTestId("ui-language").selectOption("en");
  }

  await original.click();
  await page.keyboard.press("Control+Slash");
  await page.getByRole("combobox").fill("> Save as");
  await page.getByRole("option", { name: "Save as…", exact: true }).click();
  await expect(location).toHaveValue(root);
  await location.selectOption(root + separator + "nested");
  await dialog.getByTestId("new-file-name").fill("reference-copy");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  const copy = tab("reference-copy.md");
  await expect(copy).toHaveAttribute("aria-selected", "true");
  await expect(copy).toBeFocused();
  await expect(original).toBeVisible();
  await expect.poll(() => activeDocument(page).getByRole("img", { name: "Figure", exact: true })
    .evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);

  // Opened folders only suggest locations: after closing the folder, open tabs keep Save as in their own folder.
  // The copy's parent-folder image is left to the relative path rule, so its tab closes first.
  await page.getByRole("button", { name: "Close reference-copy.md", exact: true }).click();
  await row("b.md").click();
  const second = tab("b.md");
  await expect(second).toHaveAttribute("aria-selected", "true");
  const folder = page.getByTestId("folder").filter({ has: row("b.md") });
  await folder.getByRole("button", { name: "More actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Close folder", exact: true }).click();
  await expect(row("b.md")).toHaveCount(0);
  const own = root + separator;
  await second.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Save as…", exact: true }).click();
  await expect(location).toHaveValue(own);
  await dialog.getByTestId("new-file-name").fill("standalone-copy");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  const standalone = tab("standalone-copy.md");
  await expect(standalone).toHaveAttribute("aria-selected", "true");
  await expect(standalone).toBeFocused();

  // A detached window's copy opens in the main window even though no folder contains it.
  await standalone.click({ button: "right" });
  const popup = page.waitForEvent("popup");
  await page.getByRole("menuitem", { name: "Move to new window", exact: true }).click();
  const child = await popup;
  const childTab = child.getByRole("tab", { name: "standalone-copy.md", exact: true });
  await childTab.click({ button: "right" });
  await child.getByRole("menuitem", { name: "Save as…", exact: true }).click();
  const childDialog = child.getByRole("dialog", { name: "Save as…", exact: true });
  await expect(childDialog.getByTestId("new-file-directory")).toHaveValue(own);
  await childDialog.getByTestId("new-file-name").fill("detached-copy");
  await childDialog.getByRole("button", { name: "Save", exact: true }).click();
  await childDialog.waitFor({ state: "hidden" });
  await expect(tab("detached-copy.md")).toHaveAttribute("aria-selected", "true");
  await expect(childTab).toBeVisible();
}
