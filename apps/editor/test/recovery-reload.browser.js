async (page, { expect, fileActionsRoot: root, activeDocument, openFolderPicker, enableFolderTrash, reloadDocument, waitForActivePath, recoveryRecords, showNotifications, clickAndWaitForPageClose, screenshots }) => {
  const origin = page.url().split("/").slice(0, 3).join("/");
  const sep = root.includes("\\") ? "\\" : "/";
  const row = name => page.getByRole("treeitem", { name, exact: true });
  const folder = row("trash-recovery");
  const dialog = page.getByRole("dialog");
  const read = async url => (await page.request.get(origin + url, { headers: { Connection: "close" } })).json();
  const posted = () => page.waitForResponse(r => r.url() === origin + "/api/document" && r.request().method() === "POST");
  const paragraph = activeDocument(page).locator(".document-editor p").first();
  const restore = target => target.getByTestId("recovery-prompt").getByRole("button", { name: "Restore work", exact: true });
  const review = target => target.locator(".notification-center").getByRole("button", { name: "Review recovery", exact: true });
  const close = async name => {
    await page.getByRole("button", { name: "Close " + name, exact: true }).click();
    await expect(page.getByRole("tab", { name, exact: true })).toHaveCount(0);
  };
  await openFolderPicker(page);
  await page.getByTestId("folder-path").fill(root);
  await page.getByTestId("folder-open").click();
  await row("a.md").waitFor();
  await enableFolderTrash();

  // The Host disables quick saves for a file after a rejection. Start each route with a fresh file.
  for (const viaTrash of [false, true]) {
    const name = viaTrash ? "lost-folder.md" : "lost-save.md";
    const path = [root, "trash-recovery", name].join(sep);
    const records = async () => (await recoveryRecords(page)).filter(record => record.path === path);
    const disk = () => read("/api/document?path=" + encodeURIComponent(path));
    if (await folder.getAttribute("aria-expanded") !== "true") await folder.click();
    await row(name).click();
    await waitForActivePath(page, path);
    await expect(paragraph).toHaveText("Keep my work.");
    const original = await disk();
    await paragraph.click();
    await page.keyboard.press("End");
    await page.keyboard.type(" Recovered.");
    await expect.poll(async () => (await records())[0]?.recoveryText).toContain("Recovered.");
    await page.reload();
    await restore(page).click();
    await expect(paragraph).toHaveText("Keep my work. Recovered.");
    await paragraph.click();

    const lost = page.waitForEvent("requestfailed", r => r.url().includes("/api/local-write-status?"));
    await page.route("**/api/local-write-status?*", route => route.abort("connectionreset"), { times: 1 });
    const quick = posted();
    await page.keyboard.press("Control+s");
    const candidate = await (await quick).json();
    expect(candidate.pendingLocalWrite).toBe(true);
    const request = await lost;
    expect(request.failure().errorText).toBe("net::ERR_CONNECTION_RESET");
    const status = "/api/local-write-status?path=" + encodeURIComponent(path) + "&revision=" + candidate.revision;
    await expect.poll(() => read(status)).toMatchObject({ state: "rejected", revision: original.revision });
    expect((await disk()).source).toBe(original.source);
    const before = await records();
    expect(before).toHaveLength(1);
    expect(before[0].snapshot.candidateRevision).toBe(candidate.revision);
    expect(before[0].recoveryText).toContain("Recovered.");

    const checks = [];
    const track = request => { if (request.url().endsWith("/api/folder-trash")) checks.push(request.postDataJSON().checkOnly); };
    page.on("request", track);
    await expectSteadyLayout(page.locator('.top-bar, .top-bar-group, [role="tablist"], [data-testid="sidebar"], [data-testid="activity-bar"]'), async () => {
      await reloadDocument(page);
      await expect(paragraph).toHaveText("Keep my work.");
      await showNotifications(page);
      await expect(review(page)).toBeVisible();
    });
    expect(await records()).toEqual(before);
    if (viaTrash) {
      const language = value => page.evaluate(async value => {
        await (await import("/src/i18n.ts")).i18n.changeLanguage(value);
        await document.fonts.ready;
      }, value);
      if (screenshots) await language("ko");
      for (const [width, theme] of screenshots ? [[1440, "light"], [1440, "dark"], [1920, "light"], [1920, "dark"]] : [[0]]) {
        const capture = label => page.screenshot({
          path: "tmp/recovery-reload/" + label + "-" + width + "-" + theme + ".png",
          animations: "disabled", style: ".activity-bar-status, .document-path-folder { visibility: hidden !important; }",
        });
        if (screenshots) {
          await page.setViewportSize({ width, height: width === 1920 ? 1080 : 900 });
          const html = page.locator("html");
          if (await html.getAttribute("data-theme") !== theme) await page.getByRole("button", { name: /^색상 모드:/ }).click();
          await expect(html).toHaveAttribute("data-theme", theme);
          await page.mouse.move(0, 0);
          await capture("reload");
        }
        await folder.click({ button: "right" });
        await page.getByRole("menuitem", { name: screenshots ? "폴더 삭제…" : "Delete folder…", exact: true }).click();
        const move = dialog.getByRole("button", { name: screenshots ? "휴지통으로 이동" : "Move to Trash", exact: true });
        await expect(move).toBeEnabled();
        await expectSteadyLayout(dialog, async () => {
          await move.click();
          await expect(move).toHaveAccessibleDescription(screenshots
            ? /알림에서 lost-folder\.md 복구 사본을 확인/
            : /Review recovery for lost-folder\.md in Notifications/);
        });
        if (screenshots) await capture("folder");
        await dialog.getByRole("button", { name: screenshots ? "취소" : "Cancel", exact: true }).click();
        await dialog.waitFor({ state: "hidden" });
      }
      if (screenshots) await language("en");
    }
    page.off("request", track);
    expect(checks).toEqual(viaTrash ? Array(screenshots ? 4 : 1).fill(true) : []);
    const saving = posted();
    await page.getByTestId("save").click();
    expect((await saving).status()).toBe(200);
    await expect(page.getByTestId("status")).toHaveAttribute("data-operation", "saved");
    expect((await disk()).source).toBe(original.source);
    expect(await records(), name + ": keep the rejected edit after saving the disk version").toEqual(before);
    if (viaTrash) {
      await close(name);
      expect(await records()).toEqual(before);
      if (await folder.getAttribute("aria-expanded") !== "true") await folder.click();
      await row(name).click();
      await restore(page).click();
    } else {
      // An edit in the replacement editor must not overwrite the only copy either.
      await paragraph.click();
      await page.keyboard.press("End");
      await page.keyboard.type(" Next.");
      await expect.poll(records).toHaveLength(2);
      expect(await records()).toContainEqual(before[0]);
      await reloadDocument(page);
      await dialog.getByRole("button", { name: "Discard and reload", exact: true }).click();
      await expect(paragraph).toHaveText("Keep my work.");
      await expect.poll(records).toEqual(before);
      await showNotifications(page);
      await review(page).click();
      await page.getByTestId("recovery-prompt").getByRole("button", { name: "Not now", exact: true }).click();

      // The detached owner must restore the edit before handing the unsaved tab back.
      const tab = page.getByRole("tab", { name, exact: true });
      await tab.click({ button: "right" });
      const popup = page.waitForEvent("popup");
      await page.getByRole("menuitem", { name: "Move to new window", exact: true }).click();
      const child = await popup;
      try {
        await expect(tab).toHaveCount(0);
        const content = activeDocument(child).locator(".document-editor p").first();
        await expect(content).toHaveText("Keep my work.");
        await showNotifications(child);
        await review(child).click();
        await restore(child).click();
        await expect(content).toHaveText("Keep my work. Recovered.");
        await child.getByRole("tab", { name: name + ", Unsaved changes", exact: true }).click({ button: "right" });
        await clickAndWaitForPageClose(child.getByRole("menuitem", { name: "Return to main window", exact: true }));
      } finally {
        if (!child.isClosed()) await child.close();
      }
      await waitForActivePath(page, path);
    }
    await expect(paragraph).toHaveText("Keep my work. Recovered.");
    await page.getByTestId("save").click();
    await expect.poll(records).toHaveLength(0);
    expect((await disk()).source).toContain("Keep my work. Recovered.");
    await close(name);
  }
}
