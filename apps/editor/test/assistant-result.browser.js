async (page, { closeSettingsDialog, expect, openFolderPicker, assistantFixture, fileActionsRoot, screenshots, brand, activeDocument, pluginFixture, recoveryRecords }) => {
  const origin = page.url().split('/').slice(0, 3).join('/');
  await page.reload();
  const root = fileActionsRoot, sep = root.includes('\\') ? '\\' : '/';
  const paths = ['a.md', 'b.md'].map(name => root + sep + name);
  const [converter] = pluginFixture.fileActions.plugins;
  const install = await page.request.post(origin + '/api/plugins', {
    headers: { Origin: origin, Connection: "close" },
    data: { action: 'install', directory: converter.directory }
  });
  expect((await install.json()).receipt.outcome).toBe('success');
  const settings = { provider: 'codex', permissionMode: 'opened-folders', model: 'gpt-6.1-sol', reasoningEffort: 'medium', responseLanguage: 'en' };
  await page.route('**/api/assistant/settings*', route => route.fulfill({ json: settings }));
  await page.route('**/api/assistant/models*', route => route.fulfill({ json: { provider: 'codex', models: [{ id: 'sol', model: settings.model, displayName: 'GPT Sol', defaultReasoningEffort: 'medium', supportedReasoningEfforts: [{ reasoningEffort: 'medium' }] }] } }));
  await page.route('**/api/assistant/diagnostics*', route => route.fulfill({ json: { provider: 'codex', connected: true, account: { type: 'chatgpt' } } }));
  // #1128: use an actual document creation receipt in the conversation fixture.
  expect((await page.request.delete(origin + '/api/file', { headers: { Origin: origin, Connection: "close" }, data: { root, path: paths[0] } })).ok()).toBe(true);
  const created = await page.request.put(origin + '/api/document', {
    headers: { Origin: origin, Connection: "close" },
    data: { path: paths[0], authoring: { title: "Plan", inputs: [{ key: "goal", blocks: [
      { kind: "heading", level: 2, text: "Goal" }, { kind: "paragraph", text: "Review the plan." }
    ] }] } }
  });
  expect(created.ok()).toBe(true);
  expect((await created.json()).path).toBe(paths[0]);
  const files = await Promise.all(paths.map(async path => (await page.request.get(origin + '/api/document?path=' + encodeURIComponent(path), { headers: { Connection: "close" } })).json()));
  const fileHref = name => encodeURI((root + sep + name).replaceAll('\\', '/'));
  const pluginHref = fileHref('Proposal.DOCX');
  const outsidePath = assistantFixture.document.replaceAll('\\', '/');
  const reportPath = paths[1].replaceAll('\\', '/');
  const reportUrl = 'file://' + (reportPath.startsWith('/') ? '' : '/') + encodeURI(reportPath);
  // Vite uses local file access. Supply the production Host's RootAccess refusal for this link.
  const outsideReason = 'Path is outside the allowed folders.';
  let refuseOutside = false;
  await page.route(url => url.pathname === '/api/document' && url.searchParams.get('path') === assistantFixture.document,
    route => refuseOutside ? route.fulfill({ status: 403, json: { error: outsideReason } }) : route.fallback());
  const conversation = { id: 'created-thread', title: '문서 두 개를 만들어 주세요', folders: [root], createdAt: Date.now(), updatedAt: Date.now(), ...settings,
    turns: [{ id: 'created-turn', status: 'completed', items: [{ id: 'answer', kind: 'assistant', text: `문서 두 개를 만들었습니다. [계획서 열기](${fileHref('a.md')}), [보고서 열기](${reportUrl}#L12-L20), [별도 문서](${encodeURI(outsidePath)}:12:3). [제안서 열기](${pluginHref}).` },
      ...files.map((file, i) => ({ id: 'created-' + i, kind: 'tool', text: 'create_document', status: 'completed', toolResult: { success: true, contentItems: [{ type: 'inputText', text: JSON.stringify({ path: file.path, revision: file.revision }) }] } }))] }] };
  let resumes = 0, editUndos = 0;
  let beforeUndoReply;
  const editItem = { id: "edit-files", kind: "tool", text: "기존 문서 수정", status: "completed", work: { kind: "edit" }, fileChanges: paths.slice(0, 2) };
  const sameNames = ['ref.md', 'nested' + sep + 'ref.md'].map(name => root + sep + name);
  conversation.turns[0].items.unshift(editItem, { ...editItem, id: 'edit-references', text: '참조 문서 수정', fileChanges: sameNames });
  let comparisonFailure;
  await page.route('**/api/assistant/conversations*', async route => {
    const body = route.request().method() === 'POST' ? route.request().postDataJSON() : {};
    if (body.action === 'file-change-compare' || body.action === 'file-change-undo') {
      expect([...paths, ...sameNames]).toContain(body.path);
      expect(body).toEqual({ action: body.action, id: conversation.id, turnId: conversation.turns[0].id, path: body.path });
    }
    if (body.action === 'file-change-compare' && sameNames.includes(body.path)) {
      if (comparisonFailure) { comparisonFailure = false; return route.fulfill({ status: 503, json: { error: 'Comparison temporarily unavailable.' } }); }
      return route.fulfill({ json: { before: 'a\n'.repeat(5000), after: 'b\n'.repeat(5001), sourceOnly: true, changed: false, missing: false } });
    }
    if (body.action === 'file-change-compare') return route.fulfill({ json: body.path === paths[1] ? { before: files[1].source.replace('Beta.', 'Before assistant edit.'), after: files[1].source, sourceOnly: false, changed: false, missing: false } : { before: 'Before assistant edit.\n', after: 'After assistant edit.\n', sourceOnly: true, changed: false, missing: false } });
    if (body.action === 'file-change-undo') {
      editUndos++;
      await beforeUndoReply?.();
      return route.fulfill({ json: { path: body.path } });
    }
    if (body.action === 'resume') resumes++;
    if (body.action === 'send') {
      const submissionId = body.submissionId;
      conversation.turns[0].items.unshift({ id: 'user', kind: 'user', text: '문서 두 개를 만들어 주세요', submissionId });
      return route.fulfill({ json: { submission: { id: submissionId, status: 'accepted' }, conversation } });
    }
    return route.fulfill({ json: route.request().method() === 'GET' && !route.request().url().includes('?id=') ? [conversation] : conversation });
  });
  await openFolderPicker(page); await page.getByTestId('folder-path').fill(root + sep); await page.getByTestId('folder-open').click();
  await page.getByRole('treeitem', { name: 'a.md', exact: true }).click(); await expect(activeDocument(page)).toContainText('Goal');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: /^Assistant(?: — |$)/ }).click();
  const panel = page.getByTestId('assistant-panel');
  await expect(panel.getByRole('textbox')).toBeEnabled();
  await panel.getByRole('textbox').fill('문서 두 개를 만들어 주세요'); await panel.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(panel.getByRole('link', { name: '계획서 열기', exact: true })).toBeVisible();
  const reportName = '검토 보고서.md', memoName = '비교 메모.md';
  for (const [name, title, text] of [[reportName, '검토 보고서', '시제품의 전압과 온도 측정 결과를 정리했습니다.'],
    [memoName, '비교 메모', '두 시험 조건의 차이를 비교합니다.']]) {
    const response = await page.request.put(origin + '/api/document', { headers: { Origin: origin, Connection: 'close' },
      data: { path: root + sep + name, authoring: { title, inputs: [{ key: 'summary', blocks: [{ kind: 'paragraph', text }] }] } } });
    expect(response.ok()).toBe(true);
  }
  // The Host tests exercise assistant submission routing. Use the actual Host queue and window
  // poll here so the browser assertions cover the focus handoff, including a dirty editor.
  await page.waitForResponse(response => response.url().startsWith(origin + '/api/open-file?openWindow=') &&
    response.url().includes('&openTake=1') && response.ok());
  const queueOpen = async name => {
    const response = await page.request.post(origin + '/api/open-file', { headers: { Origin: origin, Connection: 'close' }, data: { path: name.includes(sep) ? name : root + sep + name } });
    const receipt = await response.json();
    expect(response.status(), receipt.error).toBe(202);
    expect(receipt.status).toBe('queued');
  };
  const closeResult = name => page.locator('.document-tab').filter({ has: page.getByRole('tab', { name, exact: true }) }).locator('.document-tab-close').click();
  const captureOpen = (state, width, theme) => page.screenshot({
    path: `tmp/2327/${state}-${width}-ko-${theme}.png`, animations: 'disabled',
    maskColor: theme === 'light' ? '#ececf0' : '#292c33',
    mask: [page.locator('.activity-bar-status'), page.locator('.document-location'), page.locator('.sidebar-folder-header')],
  });
  const openWithPanelFocus = async theme => {
    const composer = panel.getByRole('textbox');
    await composer.focus();
    await expect(composer).toBeFocused();
    if (theme) await captureOpen('before-panel', 1440, theme);
    await queueOpen(reportName);
    await expect(activeDocument(page)).toContainText('시제품의 전압과 온도 측정 결과를 정리했습니다.');
    await expect(composer).toBeFocused();
    if (theme) await captureOpen('after-panel', 1440, theme);
    await closeResult(reportName);
  };
  const openWhileEditing = async (width, theme) => {
    const explorer = page.getByTestId('activity-bar').locator('[data-activity-id="explorer"]');
    // At 1440px the docked Assistant and Explorer together leave less than two groups' minimum width.
    const collapse = width === 1440 && await explorer.getAttribute('aria-expanded') === 'true';
    if (collapse) await explorer.click();
    const editor = activeDocument(page).locator('.tiptap');
    await editor.locator('h2').first().click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' 전압 점검 초안');
    await expect(editor).toBeFocused();
    const focusGroup = page.locator('[data-editor-group][data-focused="true"]');
    await expect(focusGroup.getByRole('tab', { name: 'a.md' })).toHaveAttribute('aria-selected', 'true');
    if (theme && width === 1440) await captureOpen('before-editing', width, theme);
    await queueOpen('diagram.svg');
    await queueOpen(memoName);
    const memo = page.getByRole('tab', { name: memoName });
    await expect(memo).toHaveAttribute('aria-selected', width === 640 ? 'false' : 'true');
    if (width === 640) await expect(page.getByRole('tabpanel', { name: memoName })).toBeHidden();
    else await expect(page.getByRole('tabpanel', { name: memoName })).toContainText('두 시험 조건의 차이를 비교합니다.');
    await expect(page.getByRole('dialog', { name: 'diagram.svg', exact: true })).toHaveCount(0);
    await expect(focusGroup.getByRole('tab', { name: 'a.md' })).toHaveAttribute('aria-selected', 'true');
    await expect(editor).toBeFocused();
    await expect(editor).toContainText('전압 점검 초안');
    if (theme) await captureOpen('after-editing', width, theme);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(editor).not.toContainText('전압 점검 초안');
    await closeResult(memoName);
    if (collapse) await explorer.click();
  };
  if (screenshots) {
    for (const theme of ['light', 'dark']) {
      await page.getByRole('button', { name: /^(Settings|설정)$/ }).click();
      await page.getByTestId('ui-language').selectOption('ko');
      await page.getByTestId('theme').selectOption(theme);
      await closeSettingsDialog(page);
      await page.screenshot({
        path: 'tmp/2301/after-1440-ko-' + theme + '.png',
        maskColor: theme === 'light' ? '#ececf0' : '#292c33',
        mask: [page.locator('.activity-bar-status'), page.locator('.document-location'), page.locator('.sidebar-folder-header')]
      });
      await openWithPanelFocus(theme);
      await openWhileEditing(1440, theme);
    }
    await page.setViewportSize({ width: 1920, height: 1080 });
    await openWhileEditing(1920, 'dark');
    await panel.getByRole('button', { name: '비서 닫기', exact: true }).click();
    await page.setViewportSize({ width: 640, height: 1000 });
    await openWhileEditing(640, 'dark');
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole('button', { name: /^비서(?: — |$)/ }).click();
    await page.getByRole('button', { name: '설정', exact: true }).click();
    await page.getByTestId('ui-language').selectOption('en');
    await closeSettingsDialog(page);
  } else {
    await openWithPanelFocus();
    await openWhileEditing(1440);
  }
  // An HTML result inside a favorite opens in the isolated preview tab, as before.
  await panel.getByRole('textbox').focus();
  await queueOpen('sheet.html');
  await expect(page.frameLocator('iframe[title="sheet.html"]').getByRole('heading', { name: 'Test HTML', exact: true })).toBeVisible();
  await closeResult('sheet.html');
  const reportLink = panel.getByRole('link', { name: '보고서 열기', exact: true });
  await reportLink.click();
  await expect(activeDocument(page)).toContainText('Beta.');
  await expect(page.getByTestId('activity-bar').getByRole('button', { name: converter.name, exact: true })).toBeVisible();
  await panel.getByRole('link', { name: '제안서 열기', exact: true }).click();
  await expect(page.getByTestId('view-workspace').locator('output')).toHaveText('Proposal.DOCX');
  await reportLink.click();
  await expect(activeDocument(page)).toContainText('Beta.');
  const outsideLink = panel.getByRole('link', { name: '별도 문서', exact: true });
  await outsideLink.click();
  await expect(activeDocument(page)).toContainText('Ordinary editable content.');
  await page.getByRole('button', { name: 'Close document.md', exact: true }).click();
  await reportLink.click();
  await expect(activeDocument(page)).toContainText('Beta.');
  refuseOutside = true;
  const dockedViewport = page.viewportSize();
  await page.setViewportSize({ width: 640, height: 1000 });
  await expect(panel).toHaveClass(/assistant-panel--overlay/);
  await outsideLink.focus();
  await page.keyboard.press('Enter');
  const notifications = page.locator('.notification-auto');
  const outsideError = notifications.getByText(outsideReason, { exact: true });
  await expect(outsideError).toHaveCount(1);
  await expect(outsideError).toBeHidden();
  await expect(panel.getByText(outsideReason, { exact: true })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Close assistant', exact: true }).click();
  await expect(outsideError).toBeVisible();
  await expect(activeDocument(page)).toContainText('Beta.');
  await notifications.getByRole('button', { name: 'Dismiss error', exact: true }).click();
  await page.setViewportSize(dockedViewport);
  await page.getByRole('button', { name: /^Assistant(?: — |$)/ }).click();
  await panel.getByRole('link', { name: '계획서 열기', exact: true }).click();
  await expect(activeDocument(page)).toContainText('Goal');
  const editRows = panel.getByTestId('assistant-file-change');
  await expect(editRows).toHaveCount(4);
  const edits = panel.locator('.assistant-step-group').filter({ hasText: 'Edited 4 files' });
  await expect(edits).not.toHaveAttribute('open');
  await expect(editRows.first()).toBeVisible();
  const comparison = page.getByRole('dialog', { name: /View changes|변경 보기/ });
  const firstChange = editRows.first().getByRole('button', { name: 'View changes', exact: true, includeHidden: true });
  // CI recorded Escape 77ms after clicking, before the Dialog's queued initial focus.
  // Hold only that focus transfer to exercise the same human-reachable window deterministically.
  const resumeDialogFocus = await page.evaluateHandle(() => {
    const focus = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (...args) {
      if (this.closest('[role="dialog"]')) return;
      focus.apply(this, args);
    };
    return () => { HTMLElement.prototype.focus = focus; };
  });
  try {
    await firstChange.click();
    await expect(comparison.getByRole('region', { name: 'Source differences' })).toContainText('Before assistant edit.');
    await expect(comparison.getByRole('region', { name: 'Source differences' })).toContainText('After assistant edit.');
    await expect(comparison.getByRole('group', { name: 'Comparison view' })).toHaveCount(0);
    await expect(firstChange).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(comparison).toBeHidden(); await expect(panel).toBeVisible();
    await expect(firstChange).toBeFocused();
  } finally {
    await resumeDialogFocus.evaluate(resume => resume());
    await resumeDialogFocus.dispose();
  }
  await editRows.nth(1).getByRole('button', { name: 'View changes', exact: true }).click();
  await expect(comparison.getByRole('region', { name: 'Before assistant edit', exact: true })).toContainText('Before assistant edit.');
  await expect(comparison.getByRole('region', { name: 'Current disk file', exact: true })).toContainText('Beta.');
  await page.keyboard.press('Escape'); await expect(comparison).toBeHidden();
  // The comparison restores focus and its tooltip can cover the preceding row.
  // Use the keyboard path from the restored focus to activate Undo.
  await expect(editRows.nth(1).getByRole('button', { name: 'View changes', exact: true })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(edits).not.toHaveAttribute('open');
  const firstUndo = editRows.first().getByRole('button', { name: 'Undo change', exact: true });
  await expect(firstUndo).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => editUndos).toBe(1);
  // The Undo request precedes the tab Reload and its dialog's final focus.
  // Wait for that handoff before starting the result-card keyboard interaction.
  await expect(page.getByRole('button', { name: 'File actions', exact: true })).toBeFocused();
  await panel.getByRole('button', { name: 'Close assistant' }).click();
  await page.getByRole('button', { name: /^Assistant(?: — |$)/ }).click();
  await expect(panel.getByRole('textbox')).toBeEnabled();
  await expect(reportLink).toBeVisible();
  expect(resumes, 'Showing the panel again keeps the loaded results').toBe(0);
  // Also exercise the restored result links and changes after explicitly reopening the history entry.
  await panel.getByRole('button', { name: 'Conversation history', exact: true }).click();
  await panel.locator('.assistant-history-open').filter({ hasText: conversation.title }).click();
  await expect(reportLink).toBeVisible();
  expect(resumes).toBe(1);
  await reportLink.click();
  const editor = activeDocument(page); await expect(editor).toContainText('Beta.');
  await editor.locator('.tiptap p').first().click(); await page.keyboard.press('End'); await page.keyboard.type(' unsaved change');
  await reportLink.press('Enter');
  await expect(editor).toContainText('unsaved change');
  await editRows.nth(1).getByRole('button', { name: 'Undo change', exact: true }).click();
  const editConfirm = page.getByRole('dialog', { name: 'Undo change?', exact: true });
  await expect(editConfirm).toBeVisible();
  await editConfirm.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(editConfirm).toBeHidden(); expect(editUndos).toBe(1);
  await expect(editor).toContainText('unsaved change');
  const references = editRows.filter({ hasText: 'ref.md' });
  const referenceCompare = references.last().getByText('View changes', { exact: true });
  if (screenshots) {
    for (const theme of ['light', 'dark']) {
      await page.getByRole('button', { name: /^(Settings|설정)$/ }).click();
      await page.getByTestId('ui-language').selectOption('ko');
      await page.getByTestId('theme').selectOption(theme);
      await closeSettingsDialog(page);
      await references.last().scrollIntoViewIfNeeded();
      const capture = state => page.screenshot({
        path: 'tmp/2313/' + state + '-1440-ko-' + theme + '.png',
        style: '.activity-bar-status, .document-location, .sidebar-folder-header { visibility: hidden; }'
      });
      await capture('rows');
      await references.last().getByText('변경 보기', { exact: true }).click();
      await expect(comparison.getByRole('alert')).toBeVisible();
      await capture('limit');
      await page.keyboard.press('Escape');
      await expect(comparison).toBeHidden();
    }
    await page.getByRole('button', { name: '설정', exact: true }).click();
    await page.getByTestId('ui-language').selectOption('en');
    await closeSettingsDialog(page);
  }
  for (const [index, folder] of ['file-actions', 'nested'].entries()) {
    const row = references.nth(index);
    await expect(row).toContainText('ref.md — ' + folder);
    for (const action of ['View changes', 'Undo change']) {
      await expect(row.getByText(action, { exact: true })).toHaveAccessibleName(action + ': ref.md — ' + folder);
    }
  }
  comparisonFailure = true;
  await referenceCompare.click();
  await expect(comparison).toHaveAccessibleName('View changes: ref.md — nested');
  await expect(comparison.getByRole('alert')).toBeVisible();
  const retry = comparison.getByRole('button', { name: 'Retry comparison' });
  await retry.click();
  await expect(comparison.getByRole('alert')).toHaveText('This file exceeds the full comparison limit.');
  await expect(retry).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(comparison).toBeHidden();
  // Other sessions' copies are independent of the open tab's cleanup on Reload.
  const writer = await page.context().newPage();
  try {
    await writer.goto(origin);
    const writeCopy = (id, text) => writer.evaluate(async ({ id, path, text }) => {
      const { recoveryStorage, RECOVERY_VERSION } = await import('/src/recovery-storage.ts');
      const ticket = await recoveryStorage.ticket(id, path);
      return recoveryStorage.write(id, ticket, () => ({
        id, path, version: RECOVERY_VERSION, recordedAt: Date.now(), recoveryText: text, snapshot: { file: { path } }
      }));
    }, { id, path: paths[1], text });
    expect(await writeCopy('unchanged', 'reviewed')).toBe(true);
    expect(await writeCopy('updated', 'reviewed')).toBe(true);
    await page.bringToFront();
    await editRows.nth(1).getByRole('button', { name: 'Undo change', exact: true }).click();
    await expect(editConfirm).toBeVisible();
    // Commit only after confirmation and the last pre-request check, before the Host responds.
    beforeUndoReply = async () => { expect(await writeCopy('updated', 'new work')).toBe(true); };
    await editConfirm.getByRole('button', { name: 'Restore and discard changes' }).click();
    await expect(editor).not.toContainText('unsaved change');
    await expect(editor).toContainText('Beta.');
    expect(editUndos).toBe(2);
    const copies = await recoveryRecords(page);
    expect(copies.find(copy => copy.id === 'unchanged')).toBeUndefined();
    expect(copies.find(copy => copy.id === 'updated')?.recoveryText).toBe('new work');
  } finally {
    beforeUndoReply = undefined;
    await writer.close();
  }
  await panel.getByRole('button', { name: 'Close assistant' }).click();
  // #2662: a window without opened folders still receives requests, including a file outside the former folder.
  await page.getByTestId('folder').first().getByRole('button', { name: 'More actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Close folder', exact: true }).click();
  await expect(page.getByTestId('folder')).toHaveCount(0);
  // The Host hands a request to the window that polled last, which may be the closed writer until this window polls again.
  await (await page.waitForRequest(request => request.url().startsWith(origin + '/api/open-file?openWindow=') && request.url().includes('&openTake=1'))).response();
  await queueOpen(memoName);
  await expect(activeDocument(page)).toContainText('두 시험 조건의 차이를 비교합니다.');
  refuseOutside = false;
  await queueOpen(assistantFixture.document);
  await expect(activeDocument(page)).toContainText('Ordinary editable content.');
  // The same Host queue delivers active HTML to the isolated viewer with no favorites.
  await queueOpen(root + sep + 'sheet.html');
  await expect(page.frameLocator('iframe[title="sheet.html"]').getByRole('heading', { name: 'Test HTML', exact: true })).toBeVisible();
  await closeResult('sheet.html');
  await page.getByRole('button', { name: /^Assistant(?: — |$)/ }).click();
  await panel.getByRole('link', { name: '제안서 열기', exact: true }).click();
  await expect(page.getByTestId('view-workspace').locator('output')).toHaveText('Proposal.DOCX');
  await expect(page.getByTestId('view-workspace').locator('output')).toBeVisible();
  await panel.getByRole('button', { name: 'Close assistant' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByTestId('ui-language').selectOption('ko');
  await page.getByTestId('theme').selectOption('dark');
  await closeSettingsDialog(page);
  await page.getByRole('button', { name: /^비서(?: — |$)/ }).click();
  await expect(panel.getByRole('textbox')).toBeEnabled();
  await page.setViewportSize({ width: 640, height: 1000 });
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.evaluate(prefix => { localStorage.setItem(prefix + '.uiLanguage', 'en'); localStorage.setItem(prefix + '.theme', 'light'); }, brand.storagePrefix);
  expect((await (await page.request.post(origin + '/api/plugins', {
    headers: { Origin: origin, Connection: "close" }, data: { action: 'unregister', id: converter.id }
  })).json()).receipt.outcome).toBe('success');
  return { links: true, pluginScreen: true, resumed: true, editUndo: true };
}
