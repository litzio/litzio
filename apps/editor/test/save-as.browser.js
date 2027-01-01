async (page, { activeDocument, closeSettingsDialog, expect, fileActionsRoot, openFolderPicker, screenshots }) => {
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
    await closeSettingsDialog(page);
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
    await page.getByRole("button", { name: "설정", exact: true }).click();
    await page.getByRole("button", { name: "화면 및 언어", exact: true }).click();
    await page.getByTestId("ui-language").selectOption("en");
    await closeSettingsDialog(page);
  }

  await original.click();
  await page.keyboard.press("Control+Slash");
  await page.getByRole("combobox").fill("> Save as");
  await page.getByRole("option", { name: "Save as…", exact: true }).click();
  await expect(location).toHaveAttribute("title", root);
  // A file of the same kind lends its name; another kind is only shown. Neither overwrites.
  const saveName = dialog.getByTestId("new-file-name");
  const option = name => dialog.getByRole("option", { name, exact: true });
  await expect(saveName).toHaveValue("ref (사본).md");
  await option("notes.txt").click();
  await expect(saveName).toHaveValue("ref (사본).md");
  await option("a.md").click();
  await expect(saveName).toHaveValue("a.md");
  await expect(location).toHaveAttribute("title", root);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(saveName).toHaveAccessibleDescription(/already exists/);
  await expect(saveName).toBeFocused();
  // One press on a folder makes it the location without entering it; the typed name stays.
  await option("nested").click();
  await expect(location).toHaveAttribute("title", root + separator + "nested");
  await expect(saveName).toHaveValue("a.md");
  await saveName.fill("reference-copy");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  const copy = tab("reference-copy.md");
  await expect(copy).toHaveAttribute("aria-selected", "true");
  await expect(copy).toBeFocused();
  await expect.poll(() => page.evaluate(() => {
    const copy = JSON.parse(localStorage.getItem("litzio.recentDocuments.v1") ?? "[]")[0];
    return Number.isSafeInteger(copy?.openedAt) && Number.isSafeInteger(copy?.savedAt) && copy.path;
  })).toBe([root, "nested", "reference-copy.md"].join(separator));
  await expect(original).toBeVisible();
  await expect.poll(() => activeDocument(page).getByRole("img", { name: "Figure", exact: true })
    .evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);

  // Opened folders only suggest locations. A detached form keeps showing the folder it will use
  // after the main window closes that folder, and the copy opens in the main window outside any folder.
  // The copy's parent-folder image is left to the relative path rule, so its tab closes first.
  await page.getByRole("button", { name: "Close reference-copy.md", exact: true }).click();
  await row("b.md").click();
  await tab("b.md").click({ button: "right" });
  const popup = page.waitForEvent("popup");
  await page.getByRole("menuitem", { name: "Move to new window", exact: true }).click();
  const child = await popup;
  const childTab = child.getByRole("tab", { name: "b.md", exact: true });
  await childTab.click({ button: "right" });
  await child.getByRole("menuitem", { name: "Save as…", exact: true }).click();
  const childDialog = child.getByRole("dialog", { name: "Save as…", exact: true });
  const childLocation = childDialog.getByTestId("new-file-directory");
  const nested = root + separator + "nested";
  await childDialog.getByRole("option", { name: "nested", exact: true }).click();
  await expect(childLocation).toHaveAttribute("title", nested);
  await page.bringToFront();
  const folder = page.getByTestId("folder").filter({ has: row("ref.md") });
  await folder.getByRole("button", { name: "More actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Close folder", exact: true }).click();
  await expect(row("ref.md")).toHaveCount(0);
  await child.bringToFront();
  await expect(childLocation).toHaveAttribute("title", nested);
  await childDialog.getByTestId("new-file-name").fill("check-location");
  const savedPath = target => target.waitForResponse(response => response.url().includes("/api/file-save-as") && response.request().method() === "POST")
    .then(response => response.json()).then(result => result.path);
  const detachedSave = savedPath(child);
  await childDialog.getByRole("button", { name: "Save", exact: true }).click();
  expect(await detachedSave).toBe(nested + separator + "check-location.md");
  await childDialog.waitFor({ state: "hidden" });
  const checked = tab("check-location.md");
  await expect(checked).toHaveAttribute("aria-selected", "true");
  await expect(childTab).toBeVisible();

  // Without opened folders, Save as starts in the file's own folder and browses any Host folder.
  // A folder made there, on the form's Host, is selected and receives the copy.
  await page.bringToFront();
  await checked.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Save as…", exact: true }).click();
  await expect(location).toHaveAttribute("title", nested);
  await dialog.getByRole("button", { name: "Up", exact: true }).click();
  await expect(location).toHaveAttribute("title", root);
  await dialog.getByRole("button", { name: "New folder", exact: true }).click();
  await dialog.getByTestId("new-folder-name").fill("picked");
  await dialog.getByTestId("new-folder-name").press("Enter");
  await expect(option("picked")).toHaveAttribute("aria-selected", "true");
  await expect(location).toHaveAttribute("title", root + separator + "picked");
  await saveName.fill("picked-copy");
  const pickedSave = savedPath(page);
  await saveName.press("Enter");
  expect(await pickedSave).toBe(root + separator + "picked" + separator + "picked-copy.md");
  await dialog.waitFor({ state: "hidden" });
  const picked = tab("picked-copy.md");
  await expect(picked).toHaveAttribute("aria-selected", "true");
  await expect(picked).toBeFocused();
}
