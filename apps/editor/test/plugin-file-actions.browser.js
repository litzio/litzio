async (page, { expect, pluginFixture, openFolderPicker, screenshots, waitForExplorerLayout }) => {
  const { folder, plugins: [converter, mail] } = pluginFixture.fileActions;
  const cli = pluginFixture.cli;
  const row = name => page.getByRole("treeitem", { name, exact: true });
  const tab = name => page.getByRole("tab", { name, exact: true });
  const action = name => page.getByRole("menuitem", { name, exact: true });
  const fileMenu = name => page.getByRole("button", { name, exact: true });
  const chooser = name => page.getByRole("dialog", { name, exact: true });
  const workspace = page.getByTestId("view-workspace").filter({ visible: true });
  const output = workspace.locator("output");
  const pdf = row("Preview.pdf");
  const proposal = row("Proposal.DOCX");
  const message = row("Message.eml");
  const diagram = row("Diagram.excalidraw.svg");
  const plainSvg = row("Plain.svg");
  const openTabMenu = async (name = "File actions") => {
    await fileMenu(name).click();
    await expect(action("Convert document")).toBeVisible();
  };
  const closeTab = name => page.getByRole("button", { name: `Close ${name}`, exact: true }).click();
  const reopenCommand = async () => {
    await page.keyboard.press("Control+/");
    await page.getByRole("combobox", { name: "Search documents and commands" }).fill(">reopen closed tab");
    return page.getByRole("option", { name: "Reopen closed tab", exact: true });
  };
  const configure = async (language, theme, target = page) => {
    await target.getByTestId("activity-bar").locator("[data-open-settings]").click();
    await target.getByTestId("theme").selectOption(theme);
    await target.getByTestId("ui-language").selectOption(language);
    await target.locator('[data-tab-id="settings"] .document-tab-close').click();
  };

  await page.setViewportSize({ width: 1440, height: 900 });
  for (const plugin of [converter, mail]) {
    expect(cli(["plugins", "install", plugin.directory]).receipt.outcome).toBe("success");
  }
  if (screenshots) await configure("en", "light");
  await openFolderPicker(page);
  await page.getByTestId("folder-path").fill(folder);
  await page.getByTestId("folder-open").click();
  await expect(pdf).toBeVisible();
  await expect(page.getByTestId("activity-bar").getByRole("button", { name: converter.name, exact: true })).toBeVisible();
  await expect(page.getByTestId("activity-bar").getByRole("button", { name: mail.name, exact: true })).toBeVisible();

  // A second main window can find the detached screen but cannot supply its file selection.
  const otherMain = await page.context().newPage();
  await otherMain.setViewportSize({ width: 1440, height: 900 });
  await otherMain.goto(page.url());
  const otherDiagram = otherMain.getByRole("treeitem", { name: "Diagram.excalidraw.svg", exact: true });
  await expect(otherDiagram).toBeVisible();
  await expect(otherMain.getByTestId("activity-bar").getByRole("button", { name: converter.name, exact: true })).toBeVisible();
  await proposal.dblclick();
  await expect(output).toHaveText("Proposal.DOCX");
  await tab(converter.name).click({ button: "right" });
  const popup = page.waitForEvent("popup");
  await action("Move to new window").click();
  const child = await popup;
  const childOutput = child.getByTestId("view-workspace").locator("output");
  await expect(childOutput).toHaveText("Proposal.DOCX");
  await expect(tab(converter.name)).toHaveCount(0);
  await child.evaluate(() => { window.focus = () => { document.body.dataset.focusRequested = "true"; }; });
  if (screenshots) {
    await configure("ko", "light", otherMain);
    await otherMain.getByRole("treeitem", { name: "Outline.md", exact: true }).click();
    await expect(otherMain.getByRole("tab", { name: "Outline.md", exact: true })).toBeVisible();
  }
  await otherDiagram.click({ button: "right" });
  await otherMain.getByRole("menuitem", { name: "Convert document", exact: true }).click();
  await expect(child.locator("body")).toHaveAttribute("data-focus-requested", "true");
  await expect(childOutput).toHaveText("Proposal.DOCX");
  await expect(otherMain.getByRole("tab", { name: converter.name, exact: true })).toHaveCount(0);
  const refusal = screenshots
    ? "이 화면은 다른 창에서 열려 있습니다. 화면을 떼어낸 주 창에서 파일을 여세요."
    : "This screen is open in another window. Open the file from the main window this screen came from.";
  await expect(otherMain.locator("#notification-list").getByText(refusal, { exact: true })).toBeVisible();
  if (screenshots) {
    await otherMain.mouse.move(1000, 400);
    for (const theme of ["light", "dark"]) {
      await otherMain.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      await otherMain.screenshot({ path: `tmp/plugin-file-actions-detached-refusal-1440-${theme}.png`, animations: "disabled" });
    }
  }
  await otherMain.close();
  await diagram.click({ button: "right" });
  await action("Convert document").click();
  await expect(childOutput).toHaveText("Diagram.excalidraw.svg");
  await child.getByRole("tab", { name: converter.name, exact: true }).click({ button: "right" });
  await child.getByRole("menuitem", { name: "Return to main window", exact: true }).click();
  await expect(output).toHaveText("Diagram.excalidraw.svg");
  await closeTab(converter.name);

  if (screenshots) {
    const capture = async name => {
      await page.evaluate(() => document.fonts.ready);
      const bar = page.getByTestId("activity-bar");
      await page.screenshot({ path: `tmp/plugin-file-actions-${name}.png`, animations: "disabled",
        mask: [bar.locator(".activity-bar-status")], maskColor: await bar.evaluate(node => getComputedStyle(node).backgroundColor) });
    };
    await pdf.click();
    await expect(tab("Preview.pdf")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(".pdf-viewer .textLayer").first().getByText("Selectable PDF text", { exact: true })).toBeVisible();
    await pdf.click({ button: "right" });
    await expect(action("Convert document")).toBeVisible();
    await capture("explorer-1440-light");
    await page.keyboard.press("Escape");
    await openTabMenu();
    await capture("pdf-tab-1440-light");
    await page.keyboard.press("Escape");
    await message.click();
    await expect(chooser("Choose a plugin to open this file")).toBeVisible();
    await capture("chooser-1440-light");
    await page.keyboard.press("Escape");

    await configure("ko", "dark");
    await message.click();
    await expect(chooser("이 파일을 열 플러그인 선택")).toBeVisible();
    await capture("chooser-1440-ko-dark");
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 640, height: 900 });
    await waitForExplorerLayout(page);
    const collapse = page.getByRole("button", { name: "탐색기 접기", exact: true });
    if (await collapse.isVisible()) await collapse.click();
    await expect(tab("Preview.pdf")).toHaveAttribute("aria-selected", "true");
    await tab("Preview.pdf").focus();
    await page.mouse.move(500, 400);
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await openTabMenu("파일 작업");
    await capture("pdf-tab-640-ko-dark");
    return;
  }

  const docx = await proposal.getAttribute("data-path");
  const pdfPath = await pdf.getAttribute("data-path");
  const diagramPath = await diagram.getAttribute("data-path");
  const plainSvgPath = await plainSvg.getAttribute("data-path");
  const options = cli(["plugins", "file-actions", docx]);
  expect(options.receipt).toMatchObject({ operation: "plugins.file-actions", scope: "host", version: 1, outcome: "success" });
  expect(options.fileActions).toMatchObject([{ plugin: converter.id, id: "open", screenId: "main", openByDefault: true }]);
  expect(cli(["plugins", "file-actions", diagramPath]).fileActions.map(entry => entry.plugin)).toEqual([converter.id, mail.id]);
  expect(cli(["plugins", "file-actions", plainSvgPath]).fileActions.map(entry => entry.plugin)).toEqual([mail.id]);

  // Single-extension .svg never overrides built-in image preview, whereas compound .excalidraw.svg does.
  await plainSvg.click();
  await expect(chooser("Plain.svg")).toBeVisible();
  await expect(chooser("Plain.svg").getByText("Read-only image preview", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await diagram.click();
  await expect(output).toHaveAttribute("title", diagramPath);
  await expect(tab(converter.name)).toHaveAttribute("aria-selected", "true");
  await diagram.click({ button: "right" });
  await action("Read-only image preview").click();
  await expect(chooser("Diagram.excalidraw.svg")).toBeVisible();
  await page.keyboard.press("Escape");
  await closeTab(converter.name);

  await pdf.dblclick();
  await expect(tab("Preview.pdf")).toHaveAttribute("aria-selected", "true");
  await expect(tab(converter.name)).toHaveCount(0);
  await pdf.click({ button: "right" });
  await action("Convert document").click();
  await expect(output).toHaveAttribute("title", pdfPath);
  await workspace.getByRole("button", { name: "Count: 0", exact: true }).click();

  await tab("Preview.pdf").click();
  await openTabMenu();
  await action("Convert document").click();
  await expect(output).toHaveAttribute("title", pdfPath);
  await expect(workspace.getByRole("button", { name: "Count: 1", exact: true })).toBeVisible();
  const before = Number(await output.getAttribute("data-request"));

  await proposal.dblclick();
  await expect(output).toHaveAttribute("title", docx);
  await expect(output).toHaveAttribute("data-request", String(before + 1));
  await expect(tab(converter.name)).toHaveCount(1);
  await proposal.click({ button: "right" });
  await action("File information").click();
  await expect(chooser("Proposal.DOCX")).toBeVisible();
  await page.keyboard.press("Escape");

  await row("Outline.md").click();
  await expect(tab("Outline.md")).toHaveAttribute("aria-selected", "true");
  await openTabMenu();
  await action("Convert document").click();
  await expect(output).toHaveText("Outline.md");
  await tab("Outline.md").click();
  await page.getByTestId("view-read").click();
  await page.getByRole("link", { name: "linked proposal", exact: true }).click();
  await expect(output).toHaveAttribute("title", docx);
  await expect(tab(converter.name)).toHaveAttribute("aria-selected", "true");

  // #2236: the active screen tab's current file is the assistant's viewed document, with no real AI call.
  const sent = [];
  const settings = { provider: "codex", permissionMode: "opened-folders", model: "gpt-6-luna", reasoningEffort: "low", responseLanguage: "en" };
  const conversation = { id: "screen-file-thread", title: "Screen file", folders: [folder], createdAt: Date.now(), updatedAt: Date.now(), ...settings, turns: [] };
  const assistantRoutes = {
    "**/api/assistant/settings*": route => route.fulfill({ json: settings }),
    "**/api/assistant/models*": route => route.fulfill({ json: { provider: "codex", models: [{ id: "luna", model: settings.model, displayName: "GPT Luna", defaultReasoningEffort: "low", supportedReasoningEfforts: [{ reasoningEffort: "low" }] }] } }),
    "**/api/assistant/diagnostics*": route => route.fulfill({ json: { provider: "codex", connected: true, account: { type: "chatgpt" } } }),
    "**/api/assistant/conversations*": route => {
      const request = route.request();
      if (request.method() === "POST" && request.postDataJSON().action === "send") {
        const body = request.postDataJSON();
        sent.push(body);
        conversation.turns.push({ id: "turn-" + sent.length, status: "completed", items: [{ id: "user-" + sent.length, kind: "user", text: body.message, submissionId: body.submissionId }] });
        return route.fulfill({ json: { submission: { id: body.submissionId, status: "accepted" }, conversation } });
      }
      return route.fulfill({ json: request.method() === "GET" && !request.url().includes("?id=") ? [conversation] : conversation });
    },
  };
  for (const [url, handler] of Object.entries(assistantRoutes)) await page.route(url, handler);
  await page.getByRole("button", { name: /^Assistant(?: — |$)/ }).click();
  const panel = page.getByTestId("assistant-panel");
  const viewed = panel.locator(".assistant-context-file > span").first();
  const sendViewed = async () => {
    const before = sent.length;
    await panel.getByRole("textbox").fill("Suggest requirements from this file");
    await panel.getByRole("button", { name: "Send message", exact: true }).click();
    await expect.poll(() => sent.length).toBe(before + 1);
    return sent.at(-1).document;
  };
  const renameFile = async (from, to) => {
    await row(from).click({ button: "right" });
    await action("Rename…").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "File name", exact: true }).fill(to);
    await dialog.getByRole("button", { name: "Rename", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
  };
  await expect(viewed).toHaveText("Proposal.DOCX");
  expect(await sendViewed()).toEqual({ path: docx });
  // A rename carries the screen's file to its new name, so a file later given the old name is never read.
  await renameFile("Proposal.DOCX", "Proposal-2236");
  await expect(viewed).toHaveText("Proposal-2236.DOCX");
  expect(await sendViewed()).toEqual({ path: await row("Proposal-2236.DOCX").getAttribute("data-path") });
  await renameFile("Proposal-2236.DOCX", "Proposal");
  await expect(viewed).toHaveText("Proposal.DOCX");
  await workspace.getByRole("button", { name: "Work on relative path", exact: true }).click();
  await expect(workspace.getByTestId("current-file-refusal")).toHaveText("Choose a file inside this screen's opened folders.");
  await workspace.getByRole("button", { name: "Work on preview", exact: true }).click();
  await expect(viewed).toHaveText("Preview.pdf");
  expect(await sendViewed()).toEqual({ path: pdfPath });
  // A closed folder's file is neither shown nor sent; reopening the folder brings the tab's file back.
  const folderSection = page.locator(`[data-testid="folder"][data-root=${JSON.stringify(folder)}]`);
  await folderSection.getByRole("button", { name: "More actions", exact: true }).click();
  await action("Close folder").click();
  await folderSection.waitFor({ state: "hidden" });
  await expect(viewed).toHaveText("No file opened");
  expect(await sendViewed()).toBeUndefined();
  await openFolderPicker(page);
  await page.getByTestId("folder-path").fill(folder);
  await page.getByTestId("folder-open").click();
  await expect(pdf).toBeVisible();
  await expect(viewed).toHaveText("Preview.pdf");
  await tab("Outline.md").click();
  await expect(viewed).toHaveText("Outline.md");
  expect(await sendViewed()).toEqual({ path: await row("Outline.md").getAttribute("data-path") });
  await tab(converter.name).click();
  await expect(viewed).toHaveText("Preview.pdf");
  // Deleting the screen's file clears it rather than sending a path that no longer exists.
  // The HTTP Host deletes through OS Trash, which tests never invoke (CI containers have none):
  // this adapter returns the Host's success reply for the synthetic file only.
  const scratch = await row("Scratch.DOCX").getAttribute("data-path");
  const trashScratch = route => {
    const input = route.request().postDataJSON();
    return route.request().method() === "DELETE" && input?.path === scratch && !input.checkOnly ? route.fulfill({ json: { path: scratch } }) : route.fallback();
  };
  await page.route("**/api/file", trashScratch);
  await row("Scratch.DOCX").dblclick();
  await expect(viewed).toHaveText("Scratch.DOCX");
  await row("Scratch.DOCX").click({ button: "right" });
  await action("Delete file…").click();
  await page.getByRole("dialog").getByRole("button", { name: "Move to Trash", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await expect(viewed).toHaveText("No file opened");
  expect(await sendViewed()).toBeUndefined();
  await page.unroute("**/api/file", trashScratch);
  await panel.getByRole("button", { name: "Close assistant", exact: true }).click();
  for (const [url, handler] of Object.entries(assistantRoutes)) await page.unroute(url, handler);

  await message.press("Enter");
  const choices = chooser("Choose a plugin to open this file");
  await expect(choices.getByRole("button", { name: "Document tools · Convert document", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(choices).toHaveCount(0);
  await expect(message).toBeFocused();
  await message.press("Space");
  await choices.getByRole("button", { name: "Mail tools · Inspect message", exact: true }).click();
  await expect(output).toHaveText("Message.eml");
  await expect(tab(mail.name)).toHaveAttribute("aria-selected", "true");

  await closeTab("Outline.md");
  await closeTab("Preview.pdf");
  await closeTab(mail.name);

  await (await reopenCommand()).click();
  await expect(output).toHaveAttribute("title", await message.getAttribute("data-path"));
  await expect(tab(mail.name)).toHaveAttribute("aria-selected", "true");
  await (await reopenCommand()).click();
  await expect(tab("Preview.pdf")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".pdf-viewer .textLayer").first().getByText("Selectable PDF text", { exact: true })).toBeVisible();
  await (await reopenCommand()).click();
  await expect(tab("Outline.md")).toHaveAttribute("aria-selected", "true");

  // A disabled screen must stop the first reopen attempt even with an older tab available.
  await closeTab("Outline.md");
  await closeTab(converter.name);
  expect(cli(["plugins", "disable", converter.id]).receipt.outcome).toBe("success");
  await expect(page.getByTestId("activity-bar").getByRole("button", { name: converter.name, exact: true })).toHaveCount(0);
  await (await reopenCommand()).click();
  await expect(page.getByText("The plugin screen is unavailable. Check that its plugin is enabled.", { exact: true }).first()).toBeAttached();
  await expect(tab(converter.name)).toHaveCount(0);
  await expect(tab("Outline.md")).toHaveCount(0);
  await (await reopenCommand()).click();
  await expect(tab("Outline.md")).toHaveAttribute("aria-selected", "true");

  // A missing PDF must fail before adding a dead tab or consuming the older entry.
  await closeTab("Outline.md");
  await closeTab("Preview.pdf");
  await page.route("**/api/file-preview?**", route => route.request().method() === "HEAD"
    ? route.fulfill({ status: 404 }) : route.continue());
  await (await reopenCommand()).click();
  await expect(page.getByText(/The PDF is missing or unavailable/).first()).toBeAttached();
  await expect(tab("Preview.pdf")).toHaveCount(0);
  await expect(tab("Outline.md")).toHaveCount(0);
  await page.unroute("**/api/file-preview?**");
  await (await reopenCommand()).click();
  await expect(tab("Outline.md")).toHaveAttribute("aria-selected", "true");
  await pdf.click();
  await expect(tab("Preview.pdf")).toHaveAttribute("aria-selected", "true");
  expect(cli(["plugins", "file-actions", docx]).fileActions).toEqual([]);
  await tab("Preview.pdf").click();
  await expect(fileMenu("File actions")).toHaveCount(0);
  await proposal.click();
  await expect(chooser("Proposal.DOCX")).toBeVisible();
  await page.keyboard.press("Escape");
  // Without a compound-extension plugin, the single-extension .svg plugin still leaves image preview intact.
  await diagram.click();
  await expect(chooser("Diagram.excalidraw.svg")).toBeVisible();
  await expect(chooser("Diagram.excalidraw.svg").getByText("Read-only image preview", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  expect(cli(["plugins", "unregister", mail.id]).receipt.outcome).toBe("success");
  await expect(page.getByTestId("activity-bar").getByRole("button", { name: mail.name, exact: true })).toHaveCount(0);
  await message.click();
  await expect(chooser("Message.eml")).toBeVisible();
}
