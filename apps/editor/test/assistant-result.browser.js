async (page, { expect, openFolderPicker, assistantFixture, fileActionsRoot, screenshots, brand, activeDocument, recoveryRecords }) => {
  const origin = page.url().split('/').slice(0, 3).join('/');
  await page.reload();
  const root = fileActionsRoot, sep = root.includes('\\') ? '\\' : '/';
  const paths = ['a.md', 'b.md', 'race-delete.md'].map(name => root + sep + name);
  const settings = { provider: 'codex', permissionMode: 'opened-folders', model: 'gpt-6.1-sol', reasoningEffort: 'medium', responseLanguage: 'en' };
  await page.route('**/api/assistant/settings*', route => route.fulfill({ json: settings }));
  await page.route('**/api/assistant/models*', route => route.fulfill({ json: { provider: 'codex', models: [{ id: 'sol', model: settings.model, displayName: 'GPT Sol', defaultReasoningEffort: 'medium', supportedReasoningEfforts: [{ reasoningEffort: 'medium' }] }] } }));
  await page.route('**/api/assistant/diagnostics*', route => route.fulfill({ json: { provider: 'codex', connected: true, account: { type: 'chatgpt' } } }));
  // #1128: use an actual template creation receipt through the same result-card/Undo path.
  expect((await page.request.delete(origin + '/api/file', { headers: { Origin: origin, Connection: "close" }, data: { root, path: paths[0] } })).ok()).toBe(true);
  const templated = await page.request.put(origin + '/api/document', { headers: { Origin: origin, Connection: "close" }, data: { path: paths[0], template: 'builtin:ai-report', language: 'en' } });
  expect(templated.ok()).toBe(true);
  const templateReceipt = await templated.json();
  expect(templateReceipt.source).not.toContain('template:');
  const files = await Promise.all(paths.map(async path => (await page.request.get(origin + '/api/document?path=' + encodeURIComponent(path), { headers: { Connection: "close" } })).json()));
  const identities = await Promise.all(paths.map(async path => (await page.request.delete(origin + '/api/file', { headers: { Origin: origin, Connection: "close" }, data: { root, path, checkOnly: true } })).json()));
  const outsidePath = assistantFixture.document.replaceAll('\\', '/');
  const reportPath = paths[1].replaceAll('\\', '/');
  const reportUrl = 'file://' + (reportPath.startsWith('/') ? '' : '/') + encodeURI(reportPath);
  // Vite uses local file access. Supply the production Host's RootAccess refusal for this link.
  const outsideReason = 'Path is outside the allowed folders.';
  await page.route(url => url.pathname === '/api/document' && url.searchParams.get('path') === assistantFixture.document,
    route => route.fulfill({ status: 403, json: { error: outsideReason } }));
  const conversation = { id: 'created-thread', title: 'Create a document', folders: [root], createdAt: Date.now(), updatedAt: Date.now(), ...settings,
    turns: [{ id: 'created-turn', status: 'completed', items: [{ id: 'answer', kind: 'assistant', text: `Created documents. [Open report](${reportUrl}#L12-L20) or [outside document](${encodeURI(outsidePath)}:12:3).` },
      ...files.map((file, i) => ({ id: 'created-' + i, kind: 'tool', text: 'create_document', status: 'completed', toolResult: { success: true, contentItems: [{ type: 'inputText', text: JSON.stringify({ path: file.path, identity: i === 0 ? templateReceipt.identity : identities[i].identity, revision: i === 0 ? templateReceipt.revision : i === 2 ? '0'.repeat(64) : file.revision }) }] } }))] }] };
  let resumes = 0, editUndos = 0;
  const editItem = { id: "edit-files", kind: "tool", text: "Update text files", status: "completed", work: { kind: "edit" }, fileChanges: paths.slice(0, 2) };
  conversation.turns[0].items.unshift(editItem);
  await page.route('**/api/assistant/conversations*', route => {
    if (route.request().method() === 'POST' && route.request().postDataJSON().action === 'file-change-compare') return route.fulfill({ json: route.request().postDataJSON().path === paths[1] ? { before: files[1].source.replace('Beta.', 'Before assistant edit.'), after: files[1].source, sourceOnly: false, changed: false, missing: false } : { before: 'Before assistant edit.\n', after: 'After assistant edit.\n', sourceOnly: true, changed: false, missing: false } });
    if (route.request().method() === 'POST' && route.request().postDataJSON().action === 'file-change-undo') { editUndos++; return route.fulfill({ json: { path: route.request().postDataJSON().path } }); }
    if (route.request().method() === 'POST' && route.request().postDataJSON().action === 'resume') resumes++;
    if (route.request().method() === 'POST' && route.request().postDataJSON().action === 'send') {
      const submissionId = route.request().postDataJSON().submissionId;
      conversation.turns[0].items.unshift({ id: 'user', kind: 'user', text: 'Create a document', submissionId });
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
  await panel.getByRole('textbox').fill('Create a document'); await panel.getByRole('button', { name: 'Send message', exact: true }).click();
  const cards = panel.getByTestId('assistant-result');
  await expect(cards).toHaveCount(3);
  const reportLink = panel.getByRole('link', { name: 'Open report', exact: true });
  await reportLink.click();
  await expect(activeDocument(page)).toContainText('Beta.');
  const outsideLink = panel.getByRole('link', { name: 'outside document', exact: true });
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
  await page.getByRole('treeitem', { name: 'a.md', exact: true }).click();
  await expect(activeDocument(page)).toContainText('Goal');
  const editRows = panel.getByTestId('assistant-file-change');
  await expect(editRows).toHaveCount(2);
  const firstChange = editRows.first().getByRole('button', { name: 'View changes', exact: true, includeHidden: true });
  const comparison = page.getByRole('dialog', { name: /View changes/ });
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
  await editRows.first().getByRole('button', { name: 'Undo change', exact: true }).click();
  await expect.poll(() => editUndos).toBe(1);
  // The Undo request precedes the tab Reload and its dialog's final focus.
  // Wait for that handoff before starting the result-card keyboard interaction.
  await expect(page.getByRole('button', { name: 'File actions', exact: true })).toBeFocused();
  const pathLabel = cards.first().locator('[data-slot="tooltip-trigger"]');
  await expect(pathLabel).toHaveText('a.md');
  await expect(pathLabel).toHaveAttribute('aria-label', paths[0]);
  await pathLabel.focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toContainText(paths[0]);
  await page.keyboard.press('Escape');
  const card = name => cards.filter({ has: page.locator('span', { hasText: name }) });
  await card('a.md').getByRole('button', { name: 'Open', exact: true }).click();
  await expect(activeDocument(page)).toContainText('Goal');
  if (screenshots) await page.screenshot({ path: 'tmp/931-result-evidence/result-1440-light-en.png' });
  await panel.getByRole('button', { name: 'Close assistant' }).click();
  await page.getByRole('button', { name: /^Assistant(?: — |$)/ }).click();
  await expect(panel.getByRole('textbox')).toBeEnabled(); expect(resumes).toBeGreaterThan(0); await expect(cards).toHaveCount(3);
  await card('a.md').getByRole('button', { name: 'Undo creation' }).click();
  await expect(card('a.md')).toContainText('Created file deleted');
  expect(await page.getByRole('dialog', { name: 'Undo document creation?' }).count()).toBe(0);
  expect((await page.request.get(origin + '/api/document?path=' + encodeURIComponent(paths[0]), { headers: { Connection: "close" } })).ok()).toBe(false);
  await card('b.md').getByRole('button', { name: 'Open', exact: true }).click();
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
  await card('b.md').getByRole('button', { name: 'Undo creation' }).click();
  const confirm = page.getByRole('dialog', { name: 'Undo document creation?' });
  await expect(confirm).toBeVisible(); await expect(confirm.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  if (screenshots) await page.screenshot({ path: 'tmp/931-result-evidence/confirm-review-1440.png' });
  await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(confirm).toBeHidden(); await expect(editor).toContainText('unsaved change');
  await expect.poll(async () => (await recoveryRecords(page)).filter(record => record.path === paths[1]).map(record => record.recoveryText).join('')).toContain('unsaved change');
  await page.reload();
  await page.getByRole('button', { name: 'Not now', exact: true }).click();
  await page.getByRole('button', { name: /^Assistant(?: — |$)/ }).click();
  await expect(panel.getByRole('textbox')).toBeEnabled();
  await panel.getByRole('button', { name: 'Conversation history' }).click();
  await panel.getByRole('button', { name: /^Create a document/ }).click();
  await expect(cards).toHaveCount(3);
  const retained = (await recoveryRecords(page)).filter(record => record.path === paths[1]);
  expect(retained.length).toBeGreaterThan(0);
  await card('b.md').getByRole('button', { name: 'Undo creation' }).click(); await expect(confirm).toBeVisible();
  await page.keyboard.press('Escape'); await expect(confirm).toBeHidden();
  await expect(card('b.md').getByRole('button', { name: 'Undo creation' })).toBeFocused();
  expect((await recoveryRecords(page)).filter(record => record.path === paths[1])).toEqual(retained);
  expect((await page.request.get(origin + '/api/document?path=' + encodeURIComponent(paths[1]), { headers: { Connection: "close" } })).ok()).toBe(true);
  await card('b.md').getByRole('button', { name: 'Undo creation' }).click(); await expect(confirm).toBeVisible();
  await page.evaluate(async path => {
    const { recoveryStorage } = await import('/src/recovery-storage.ts');
    const record = (await recoveryStorage.list()).find(record => record.path === path);
    const ticket = await recoveryStorage.ticket(record.id, path);
    await recoveryStorage.write(record.id, ticket, () => ({ ...record, recoveryText: record.recoveryText + ' newer work', recordedAt: Date.now() }));
  }, paths[1]);
  await confirm.getByRole('button', { name: 'Delete and discard changes' }).click();
  await expect(card('b.md').getByRole('button', { name: 'Undo creation' })).toHaveAccessibleDescription(/changed during the operation/);
  await expect(panel.getByRole('alert').filter({ hasText: 'changed during the operation' })).toBeVisible();
  expect((await page.request.get(origin + '/api/document?path=' + encodeURIComponent(paths[1]), { headers: { Connection: "close" } })).ok()).toBe(true);
  expect((await recoveryRecords(page)).find(record => record.path === paths[1]).recoveryText).toContain('newer work');
  await card('b.md').getByRole('button', { name: 'Undo creation' }).click(); await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Delete and discard changes' }).click();
  await expect(card('b.md')).toContainText('Created file deleted');
  // Changed disk needs confirmation even with no open tab.
  const diskUndo = card('race-delete.md').getByRole('button', { name: 'Undo creation' });
  await diskUndo.focus(); await diskUndo.press('Enter'); await expect(confirm).toBeVisible();
  await page.keyboard.press('Escape'); await expect(confirm).toBeHidden(); await expect(diskUndo).toBeFocused();
  await panel.getByRole('button', { name: 'Close assistant' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByTestId('ui-language').selectOption('ko'); await page.getByTestId('theme').selectOption('dark'); await page.locator('[data-tab-id="settings"] .document-tab-close').click();
  await page.getByRole('button', { name: /^비서(?: — |$)/ }).click(); await expect(panel.getByRole('textbox')).toBeEnabled();
  if (screenshots) await page.screenshot({ path: 'tmp/931-result-evidence/result-1440-dark-ko.png' });
  await page.setViewportSize({ width: 640, height: 1000 });
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  if (screenshots) await page.screenshot({ path: 'tmp/931-result-evidence/result-640-dark-ko.png' });
  await card('race-delete.md').getByRole('button', { name: '되돌리기' }).click();
  await expect(page.getByRole('dialog', { name: '만든 문서를 되돌릴까요?' })).toBeVisible();
  if (screenshots) await page.screenshot({ path: 'tmp/931-result-evidence/confirm-review-640.png' });
  await page.keyboard.press('Escape');
  if (screenshots) {
    await panel.getByRole('button', { name: '비서 닫기' }).click();
    await page.getByRole('button', { name: '설정', exact: true }).click();
    await page.getByTestId('theme').selectOption('light'); await page.locator('[data-tab-id="settings"] .document-tab-close').click();
    await page.getByRole('button', { name: /^비서(?: — |$)/ }).click();
    await expect(panel.getByRole('textbox')).toBeEnabled();
    await page.screenshot({ path: 'tmp/931-result-evidence/result-640-light-ko.png' });
  }
  // Same-name receipts must stay distinguishable, including after history polling.
  const duplicatePaths = ['drafts/a.md', 'published/a.md'].map(relative => root + sep + relative.replaceAll('/', sep));
  conversation.turns[0].items.push(...duplicatePaths.map((path, index) => ({
    id: 'duplicate-' + index, kind: 'tool', text: 'create_document', status: 'completed',
    toolResult: { success: true, contentItems: [{ type: 'inputText', text: JSON.stringify({ path, revision: files[0].revision }) }] }
  })));
  await expect(cards).toHaveCount(5);
  for (const [index, label] of ['drafts/a.md', 'published/a.md'].entries()) {
    const target = cards.locator('[data-slot="tooltip-trigger"]').filter({ hasText: label });
    await expect(target).toHaveText(label);
    await expect(target).toHaveAttribute('aria-label', duplicatePaths[index]);
  }
  await page.evaluate(prefix => { localStorage.setItem(prefix + '.uiLanguage', 'en'); localStorage.setItem(prefix + '.theme', 'light'); }, brand.storagePrefix);
  return { receiptCards: true, resumed: true, cleanUndo: true, dirtyConfirmation: true, diskConfirmation: true };
}
