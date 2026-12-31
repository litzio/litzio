async (page, { expect, fileActionsRoot: root, activeDocument, openFolderPicker, enableFolderTrash, reloadDocument, waitForActivePath, recoveryRecords, screenshots }) => {
  const origin = page.url().split("/").slice(0, 3).join("/");
  const sep = root.includes("\\") ? "\\" : "/";
  const row = name => page.getByRole("treeitem", { name, exact: true });
  const folder = row("trash-recovery");
  const dialog = page.getByRole("dialog");
  const read = async url => (await page.request.get(origin + url, { headers: { Connection: "close" } })).json();
  const posted = () => page.waitForResponse(r => r.url() === origin + "/api/document" && r.request().method() === "POST");
  const paragraph = activeDocument(page).locator(".document-editor p").first();
  const restore = page.getByTestId("recovery-prompt").getByRole("button", { name: "Restore work", exact: true });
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
    await restore.click();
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
          await expect(move).toHaveAccessibleDescription(/lost-folder\.md/);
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
    expect.soft((await records()).length, name + ": keep the rejected edit after saving the disk version").toBe(1);
    await page.getByRole("button", { name: "Close " + name, exact: true }).click();
    await expect(page.getByRole("tab", { name, exact: true })).toHaveCount(0);
  }
}
