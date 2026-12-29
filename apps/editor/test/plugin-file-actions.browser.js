async (page, { closeSettingsDialog, brand, clickAndWaitForPageClose, expect, pluginFixture, openFolderPicker, screenshots, waitForExplorerLayout }) => {
  const { folder, plugins: [converter, mail] } = pluginFixture.fileActions;
  const cli = pluginFixture.cli;
  const row = name => page.getByRole("treeitem", { name, exact: true });
  const fileScreenRow = '[data-tab-id^="screen-file:"]';
  const tab = name => page.locator(`.document-tab:not(${fileScreenRow})`).getByRole("tab", { name, exact: true });
  const screenTab = (name, target = page) => target.locator(fileScreenRow).getByRole("tab", { name, exact: true });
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
  const closeTab = (name, fileScreen = false) => page.locator(fileScreen ? fileScreenRow : `.document-tab:not(${fileScreenRow})`)
    .getByRole("button", { name: `Close ${name}`, exact: true }).click();
  const reopenCommand = async () => {
    await page.keyboard.press("Control+/");
    await page.getByRole("combobox", { name: "Search documents and commands" }).fill(">reopen closed tab");
    return page.getByRole("option", { name: "Reopen closed tab", exact: true });
  };
  const configure = async (language, theme, target = page) => {
    await target.getByTestId("activity-bar").locator("[data-open-settings]").click();
    await target.getByTestId("theme").selectOption(theme);
    await target.getByTestId("ui-language").selectOption(language);
    await closeSettingsDialog(target);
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

  // Hold the first catalog, then expose the partial list until the real plugin actions can be used.
  const catalog = "**/api/plugin-screens";
  const first = Promise.withResolvers();
  let state = "loading";
  const partial = async route => {
    await first.promise;
    await route.fulfill({ json: { screens: [], fileActionsState: state } });
  };
  await page.route(catalog, partial);
  const guidance = "This file cannot be edited in Litzio.";
  const waiting = async name => {
    await row(name).click();
    const dialog = chooser(name);
    await expect(dialog.getByRole("status")).toHaveText("Loading");
    await expect(dialog.getByText(guidance)).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Browse official plugins" })).toHaveCount(0);
  };
  try {
    await page.reload();
    await waiting("Message.eml");
    await page.keyboard.press("Escape");
    await expect(chooser("Message.eml")).toHaveCount(0);
    const loaded = page.waitForResponse(async response => response.url().endsWith("/api/plugin-screens") &&
      (await response.json()).fileActionsState === "loading");
    first.resolve();
    await loaded;
    await expect(proposal).not.toHaveAttribute("aria-description", guidance);
    const outline = await row("Outline.md").getAttribute("data-path");
    await waiting("Scratch.DOCX");
    // A Host request can arrive while the modal blocks tree clicks.
    expect(await page.evaluate(async path => (await fetch("/api/open-file", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path }),
    })).status, outline)).toBe(202);
    await expect(chooser("Scratch.DOCX")).toHaveCount(0);
    await expect(tab("Outline.md")).toHaveAttribute("aria-selected", "true");
    await closeTab("Outline.md");
    await waiting("README");
    state = "unavailable";
    await expect(chooser("README").getByText(guidance)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(proposal).toHaveAttribute("aria-description", guidance);
    state = "loading";
    await expect(proposal).not.toHaveAttribute("aria-description", guidance);
    await waiting("Proposal.DOCX");
  } finally {
    first.resolve();
    await page.unroute(catalog, partial);
  }
  await expect(output).toHaveText("Proposal.DOCX");
  await expect(chooser("Proposal.DOCX")).toHaveCount(0);
  await expect(chooser("Choose a plugin to open this file")).toHaveCount(0);
  await expect(screenTab("Scratch.DOCX")).toHaveCount(0);
  await closeTab("Proposal.DOCX", true);

  await expect(page.getByTestId("activity-bar").getByRole("button", { name: converter.name, exact: true })).toBeVisible();
  await expect(page.getByTestId("activity-bar").getByRole("button", { name: mail.name, exact: true })).toBeVisible();

  // #2737: a file only one plugin opens by default has the icon its action declares, in Explorer and folder windows.
  const drawn = icon => new RegExp(`(?:^| )lucide-${icon}(?: |$)`);
  const expectMessageIcon = async icon => {
    await expect(message.locator(".sidebar-tree-icon")).toHaveClass(drawn(icon));
    await page.keyboard.press("Control+/");
    await page.getByRole("combobox", { name: "Search documents and commands" }).fill(">new document");
    await page.getByRole("option", { name: "New document…", exact: true }).click();
    const saveWindow = page.getByRole("dialog", { name: "New document", exact: true });
    await expect(saveWindow.getByRole("option", { name: "Message.eml", exact: true }).locator("svg")).toHaveClass(drawn(icon));
    await page.keyboard.press("Escape");
    await saveWindow.waitFor({ state: "hidden" });
  };
  if (!screenshots) {
    // Two plugins open the message, so neither icon stands for it.
    await expectMessageIcon("file");
    // Litzio does not know the converter's icon name: its places keep their default icons.
    await expect(page.getByTestId("activity-bar").getByRole("button", { name: converter.name, exact: true }).locator("svg")).toHaveClass(drawn("layout-dashboard"));
    await pdf.click({ button: "right" });
    await expect(action("Convert document").locator("svg")).toHaveClass(drawn("file-text"));
    await page.keyboard.press("Escape");
    await expect(action("Convert document")).toHaveCount(0);
  }

  // A second main window may open another file, but cannot replace the detached file's selection.
  const otherMain = await page.context().newPage();
  await otherMain.setViewportSize({ width: 1440, height: 900 });
  await otherMain.goto(page.url());
  const otherDiagram = otherMain.getByRole("treeitem", { name: "Diagram.excalidraw.svg", exact: true });
  const otherProposal = otherMain.getByRole("treeitem", { name: "Proposal.DOCX", exact: true });
  const otherProposalOutput = otherMain.getByTestId("view-workspace").locator("output").filter({ hasText: /^Proposal\.DOCX$/ });
  await expect(otherDiagram).toBeVisible();
  await expect(otherMain.getByTestId("activity-bar").getByRole("button", { name: converter.name, exact: true })).toBeVisible();
  let otherProposalRequest;
  if (!screenshots) {
    await otherProposal.dblclick();
    await expect(otherProposalOutput).toBeVisible();
    otherProposalRequest = await otherProposalOutput.getAttribute("data-request");
  }
  await proposal.dblclick();
  await expect(output).toHaveText("Proposal.DOCX");
  await screenTab("Proposal.DOCX").click({ button: "right" });
  const popup = page.waitForEvent("popup");
  await action("Move to new window").click();
  const child = await popup;
  const childOutput = child.getByTestId("view-workspace").locator("output");
  await expect(childOutput).toHaveText("Proposal.DOCX");
  await expect(screenTab("Proposal.DOCX")).toHaveCount(0);
  await child.evaluate(() => { window.focus = () => { document.body.dataset.focusRequested = "true"; }; });
  if (screenshots) {
    await configure("ko", "light", otherMain);
    await otherMain.getByRole("treeitem", { name: "Outline.md", exact: true }).click();
    await expect(otherMain.getByRole("tab", { name: "Outline.md", exact: true })).toBeVisible();
  }
  await otherDiagram.click({ button: "right" });
  await otherMain.getByRole("menuitem", { name: "Convert document", exact: true }).click();
  await expect(screenTab("Diagram.excalidraw.svg", otherMain)).toBeVisible();
  await otherProposal.dblclick();
  await expect(child.locator("body")).toHaveAttribute("data-focus-requested", "true");
  await expect(childOutput).toHaveText("Proposal.DOCX");
  if (screenshots) await expect(screenTab("Proposal.DOCX", otherMain)).toHaveCount(0);
  else {
    await expect(otherProposalOutput).toHaveAttribute("data-request", otherProposalRequest);
    await expect(screenTab("Diagram.excalidraw.svg", otherMain)).toHaveAttribute("aria-selected", "true");
  }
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
    await otherMain.close();
    await diagram.click({ button: "right" });
    await action("Convert document").click();
    await expect(output).toHaveText("Diagram.excalidraw.svg");
    await expect(childOutput).toHaveText("Proposal.DOCX");
    await screenTab("Proposal.DOCX", child).click({ button: "right" });
    await clickAndWaitForPageClose(child.getByRole("menuitem", { name: "주 창으로 돌려보내기", exact: true }));
    await expect(output).toHaveText("Proposal.DOCX");
    await configure("en", "light");

    const capture = async name => {
      await page.evaluate(() => document.fonts.ready);
      const bar = page.getByTestId("activity-bar");
      await page.screenshot({ path: `tmp/plugin-file-actions-${name}.png`, animations: "disabled",
        mask: [bar.locator(".activity-bar-status")], maskColor: await bar.evaluate(node => getComputedStyle(node).backgroundColor) });
    };
    await page.mouse.move(1000, 400);
    await capture("2242-tabs-1440-light");
    await screenTab("Proposal.DOCX").click({ button: "right" });
    await action("Open to the right").click();
    await expect(output).toHaveText(["Diagram.excalidraw.svg", "Proposal.DOCX"]);
    await page.mouse.move(1000, 400);
    await capture("2242-split-1440-light");
    await page.setViewportSize({ width: 1920, height: 1080 });
    await capture("2242-split-1920-light");
    await page.setViewportSize({ width: 1440, height: 900 });
    await configure("ko", "dark");
    await capture("2242-split-1440-ko-dark");
    await page.setViewportSize({ width: 640, height: 900 });
    await waitForExplorerLayout(page);
    await expect(output).toHaveText("Proposal.DOCX");
    await capture("2242-tabs-640-ko-dark");
    await page.setViewportSize({ width: 1440, height: 900 });
    await configure("en", "light");
    await closeTab("Proposal.DOCX", true);
    await closeTab("Diagram.excalidraw.svg", true);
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
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1440, height: 900 });
    await configure("en", "light");
    await closeTab("Preview.pdf");
  } else {
    await diagram.click({ button: "right" });
    await action("Convert document").click();
    await expect(output).toHaveText("Diagram.excalidraw.svg");
    await expect(childOutput).toHaveText("Proposal.DOCX");

    // The second window's detached target must not overwrite the first window's restore entry.
    await screenTab("Diagram.excalidraw.svg", otherMain).click({ button: "right" });
    const otherPopup = otherMain.waitForEvent("popup");
    await otherMain.getByRole("menuitem", { name: "Move to new window", exact: true }).click();
    const otherChild = await otherPopup;
    await expect(screenTab("Diagram.excalidraw.svg", otherChild)).toBeVisible();
    // Closing the second main window's local copy must leave the first child's restore entry intact.
    await otherMain.getByRole("button", { name: "Close Proposal.DOCX", exact: true }).click();
    await expect(screenTab("Proposal.DOCX", otherMain)).toHaveCount(0);
    await expect(childOutput).toHaveText("Proposal.DOCX");
    const restartChildClosed = child.waitForEvent("close");
    await page.reload();
    await restartChildClosed;
    await expect(output).toHaveText("Proposal.DOCX");
    await expect(output).toHaveAttribute("data-action", "open");
    await expect(output).toHaveAttribute("data-request", /^\d+$/);
    await expect(screenTab("Diagram.excalidraw.svg")).toHaveCount(0);
    await screenTab("Diagram.excalidraw.svg", otherChild).click({ button: "right" });
    await clickAndWaitForPageClose(otherChild.getByRole("menuitem", { name: "Return to main window", exact: true }));
    await expect(screenTab("Diagram.excalidraw.svg", otherMain)).toBeVisible();
    await otherMain.getByRole("button", { name: "Close Diagram.excalidraw.svg", exact: true }).click();
    await closeTab("Proposal.DOCX", true);
    // Returning or restoring a detached tab ends its startup restore entry.
    const restoreKey = `${brand.storagePrefix}.detachedScreenTargets`;
    expect(await otherMain.evaluate(key => JSON.parse(localStorage.getItem(key) ?? "[]"), restoreKey)).toEqual([]);
    await otherMain.reload();
    await expect(otherDiagram).toBeVisible();
    await expect(otherMain.getByTestId("activity-bar").getByRole("button", { name: converter.name, exact: true })).toBeVisible();
    await expect(screenTab("Diagram.excalidraw.svg", otherMain)).toHaveCount(0);
    await expect(screenTab("Proposal.DOCX", otherMain)).toHaveCount(0);
    await otherMain.close();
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
  await expect(screenTab("Diagram.excalidraw.svg")).toHaveAttribute("aria-selected", "true");
  await diagram.click({ button: "right" });
  await action("Read-only image preview").click();
  await expect(chooser("Diagram.excalidraw.svg")).toBeVisible();
  await page.keyboard.press("Escape");
  await closeTab("Diagram.excalidraw.svg", true);

  await pdf.dblclick();
  await expect(tab("Preview.pdf")).toHaveAttribute("aria-selected", "true");
  await expect(screenTab("Preview.pdf")).toHaveCount(0);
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
  await expect(screenTab("Proposal.DOCX")).toHaveCount(1);
  await expect(screenTab("Preview.pdf")).toHaveCount(1);
  await expect(workspace.getByRole("button", { name: "Count: 0", exact: true })).toBeVisible();
  await workspace.getByRole("button", { name: "Count: 0", exact: true }).click();
  await screenTab("Proposal.DOCX").click({ button: "right" });
  await action("Save as…").hover();
  await expect(page.getByText("Creates a copy from the saved contents and opens it in a new tab.", { exact: true })).toBeVisible();
  await action("Save as…").click();
  const saveAs = chooser("Save as…");
  await expect(saveAs.getByTestId("new-file-name")).toHaveValue("Proposal (사본).DOCX");
  await saveAs.getByRole("button", { name: "Save", exact: true }).click();
  await saveAs.waitFor({ state: "hidden" });
  const copyTab = screenTab("Proposal (사본).DOCX");
  await expect(copyTab).toHaveAttribute("aria-selected", "true");
  await expect(copyTab).toBeFocused();
  await expect(output).toHaveText("Proposal (사본).DOCX");
  await expect(screenTab("Proposal.DOCX")).toBeVisible();
  await expect(proposal).toBeVisible();
  await closeTab("Proposal (사본).DOCX", true);
  await screenTab("Proposal.DOCX").click();
  await expect(output).toHaveAttribute("title", docx);
  await expect(workspace.getByRole("button", { name: "Count: 1", exact: true })).toBeVisible();
  await screenTab("Preview.pdf").click();
  await expect(workspace.getByRole("button", { name: "Count: 1", exact: true })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(screenTab("Proposal.DOCX")).toBeFocused();
  await screenTab("Proposal.DOCX").click({ button: "right" });
  await action("Open to the right").click();
  await expect(output).toHaveText(["Preview.pdf", "Proposal.DOCX"]);
  await screenTab("Proposal.DOCX").click({ button: "right" });
  await action("Move to other group").click();
  await expect(output).toHaveText("Proposal.DOCX");
  // The Activity bar still opens its own tab while both file tabs remain available.
  await page.getByTestId("activity-bar").getByRole("button", { name: converter.name, exact: true }).click();
  await expect(tab(converter.name)).toHaveAttribute("aria-selected", "true");
  await expect(output).toHaveText("No file");
  await closeTab(converter.name);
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
  await expect(screenTab("Proposal.DOCX")).toHaveAttribute("aria-selected", "true");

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
    const name = page.getByTestId("sidebar").getByRole("textbox", { name: "File name", exact: true });
    await name.fill(to);
    await name.press("Enter");
    await row(from).waitFor({ state: "detached" });
  };
  await expect(viewed).toHaveText("Proposal.DOCX");
  expect(await sendViewed()).toEqual({ path: docx });
  await screenTab("Preview.pdf").click();
  await expect(viewed).toHaveText("Preview.pdf");
  expect(await sendViewed()).toEqual({ path: pdfPath });
  await screenTab("Proposal.DOCX").click();
  // A rename carries the screen's file to its new name, so a file later given the old name is never read.
  await renameFile("Proposal.DOCX", "Proposal-2236");
  await expect(viewed).toHaveText("Proposal-2236.DOCX");
  expect(await sendViewed()).toEqual({ path: await row("Proposal-2236.DOCX").getAttribute("data-path") });
  await row("Proposal-2236.DOCX").dblclick();
  await expect(screenTab("Proposal-2236.DOCX")).toHaveCount(1);
  await renameFile("Proposal-2236.DOCX", "Proposal");
  await expect(viewed).toHaveText("Proposal.DOCX");
  await workspace.getByRole("button", { name: "Work on relative path", exact: true }).click();
  await expect(workspace.getByTestId("current-file-refusal")).toHaveText("Use an absolute file path on this screen's Host.");
  // #2662: an absolute path is accepted, but the Host refuses to observe a file outside its --root, so it is never read.
  const outside = pluginFixture.fileActions.outsideRoot;
  const refused = page.waitForResponse(response => response.status() === 403 && response.url().includes("/api/folder-version?") &&
    decodeURIComponent(response.url().replaceAll("+", " ")).includes(JSON.stringify(outside)));
  await workspace.getByRole("button", { name: "Work outside the Host root", exact: true }).click();
  await expect(workspace.getByTestId("current-file-refusal")).toHaveText("");
  await refused;
  await expect(viewed).toHaveText("No file opened");
  expect(await sendViewed()).toBeUndefined();
  await workspace.getByRole("button", { name: "Work on preview", exact: true }).click();
  await expect(viewed).toHaveText("Preview.pdf");
  expect(await sendViewed()).toEqual({ path: pdfPath });
  // #2482: the built-in viewer supplies its own file, independently of plugin screens.
  const csv = row("Sample.csv");
  await csv.click();
  await expect(tab("Sample.csv")).toHaveAttribute("aria-selected", "true");
  await expect(viewed).toHaveText("Sample.csv");
  const csvPath = await csv.getAttribute("data-path");
  expect(await sendViewed()).toEqual({ path: csvPath });
  await screenTab("Proposal.DOCX").click();
  // #2662: opened folders are favorites, so closing the folder keeps the files the Host still allows.
  const folderSection = page.locator(`[data-testid="folder"][data-root=${JSON.stringify(folder)}]`);
  const closeFolder = async () => {
    await folderSection.getByRole("button", { name: "More actions", exact: true }).click();
    await action("Close folder").click();
    await folderSection.waitFor({ state: "hidden" });
  };
  const restoreFolder = async () => {
    await openFolderPicker(page);
    await page.getByTestId("folder-path").fill(folder);
    await page.getByTestId("folder-open").click();
    // The tree can render while the closing picker still blocks Ctrl+/.
    await expect(page.getByTestId("folder-open")).toHaveCount(0);
    await expect(pdf).toBeVisible();
  };
  await closeFolder();
  await expect(viewed).toHaveText("Preview.pdf");
  expect(await sendViewed()).toEqual({ path: pdfPath });
  // With no opened folder at all, the screen can still choose a file the Host allows.
  await expect(page.locator('[data-testid="folder"]')).toHaveCount(0);
  await workspace.getByRole("button", { name: "Work outside the Host root", exact: true }).click();
  await expect(viewed).toHaveText("No file opened");
  await workspace.getByRole("button", { name: "Work on preview", exact: true }).click();
  await expect(workspace.getByTestId("current-file-refusal")).toHaveText("");
  await expect(viewed).toHaveText("Preview.pdf");
  await tab("Sample.csv").click();
  await expect(viewed).toHaveText("Sample.csv");
  expect(await sendViewed()).toEqual({ path: csvPath });
  await screenTab("Proposal.DOCX").click();
  await restoreFolder();
  await expect(viewed).toHaveText("Preview.pdf");
  await tab("Sample.csv").click();
  await expect(viewed).toHaveText("Sample.csv");
  await tab("Outline.md").click();
  await expect(viewed).toHaveText("Outline.md");
  expect(await sendViewed()).toEqual({ path: await row("Outline.md").getAttribute("data-path") });
  await screenTab("Proposal.DOCX").click();
  await expect(viewed).toHaveText("Preview.pdf");
  // Deleting the entry file closes its screen tab through the document deletion path.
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
  await expect(screenTab("Scratch.DOCX")).toHaveCount(0);
  await screenTab("Proposal.DOCX").click();
  await expect(viewed).toHaveText("Preview.pdf");
  await page.unroute("**/api/file", trashScratch);
  await panel.getByRole("button", { name: "Close assistant", exact: true }).click();
  for (const [url, handler] of Object.entries(assistantRoutes)) await page.unroute(url, handler);

  await message.press("Enter");
  const choices = chooser("Choose a plugin to open this file");
  await expect(choices.getByRole("button", { name: "Document tools · Convert document", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(choices).toHaveCount(0);
  await expect(message).toBeFocused();
  const messagePath = await message.getAttribute("data-path");
  // A modal blocks pointer input to Explorer. Deliver the independent folder action directly.
  const removeBehindDialog = async dialog => {
    await expect(dialog).toBeVisible();
    await folderSection.locator("[data-folder-menu]").dispatchEvent("click");
    await page.getByRole("menuitem", { name: "Close folder", includeHidden: true }).dispatchEvent("click");
    await expect(folderSection).toHaveCount(0);
    await expect(dialog).toBeVisible();
  };
  await plainSvg.click();
  await removeBehindDialog(chooser("Plain.svg"));
  await expect(chooser("Plain.svg").getByRole("img")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chooser("Plain.svg")).toHaveCount(0);
  await restoreFolder();
  await message.press("Space");
  await removeBehindDialog(choices);
  const checked = page.waitForResponse(response => response.url().includes("/api/linked-file?") && response.ok());
  await choices.getByRole("button", { name: "Message viewer · Inspect message", exact: true }).click();
  await checked;
  await expect(output).toHaveText("Message.eml");
  await expect(screenTab("Message viewer · Message.eml")).toHaveAttribute("aria-selected", "true");

  await closeTab("Outline.md");
  await closeTab("Preview.pdf");
  await closeTab("Message viewer · Message.eml", true);

  await restoreFolder();
  const pending = Promise.withResolvers();
  const parentListing = /\/api\/folder\?(?!.*background=)/;
  await page.route(parentListing, async route => {
    await pending.promise;
    await route.continue();
  }, { times: 1 });
  try {
    const listing = page.waitForRequest(parentListing);
    await (await reopenCommand()).click();
    await listing;
    await closeFolder();
  } finally { pending.resolve(); }
  await expect(output).toHaveAttribute("title", messagePath);
  await expect(screenTab("Message viewer · Message.eml")).toHaveAttribute("aria-selected", "true");
  await restoreFolder();
  await (await reopenCommand()).click();
  await expect(tab("Preview.pdf")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".pdf-viewer .textLayer").first().getByText("Selectable PDF text", { exact: true })).toBeVisible();
  await (await reopenCommand()).click();
  await expect(tab("Outline.md")).toHaveAttribute("aria-selected", "true");

  // A disabled screen must stop the first reopen attempt even with an older tab available.
  await closeTab("Outline.md");
  await closeTab("Proposal.DOCX", true);
  expect(cli(["plugins", "disable", converter.id]).receipt.outcome).toBe("success");
  await expect(page.getByTestId("activity-bar").getByRole("button", { name: converter.name, exact: true })).toHaveCount(0);
  await (await reopenCommand()).click();
  await expect(page.getByText("The plugin screen is unavailable. Check that its plugin is enabled.", { exact: true }).first()).toBeAttached();
  await expect(screenTab("Proposal.DOCX")).toHaveCount(0);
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
  await expectMessageIcon("mail-open");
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
  await expectMessageIcon("file");
  await message.click();
  await expect(chooser("Message.eml")).toBeVisible();
}
