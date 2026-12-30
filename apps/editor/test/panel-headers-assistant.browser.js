async (page, { expect, openPath, assistantFixture, screenshots, brand }) => {
  const settings = { provider: 'codex', permissionMode: 'opened-folders', model: 'gpt-6-luna', reasoningEffort: 'low' };
  const statuses = ['completed', 'success', 'failed', 'declined', 'interrupted', 'pending', 'inProgress', 'running', 'future-state'];
  let conversation;
  await page.route('**/api/assistant/settings*', r => r.fulfill({ json: settings }));
  await page.route('**/api/assistant/models*', r => r.fulfill({ json: { provider: 'codex', models: [{ id: 'luna', model: settings.model, displayName: 'GPT Luna', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] }] } }));
  await page.route('**/api/assistant/diagnostics*', r => r.fulfill({ json: { connected: true, account: { type: 'chatgpt' } } }));
  await page.route('**/api/assistant/conversations*', r => {
    if (r.request().method() === 'POST' && r.request().postDataJSON().action === 'send') {
      const body = r.request().postDataJSON();
      conversation = { id: 'headers-fixture', title: '문서 검토', ...settings, folders: [], createdAt: 1, updatedAt: 1,
        turns: [{ id: 'turn', status: 'inProgress', items: [
          { id: 'user', kind: 'user', text: '문서를 검토해 주세요.', submissionId: body.submissionId },
          ...statuses.map((status, i) => ({ id: 'tool-' + i, kind: 'tool', text: '문서 검토 · report.md', status })),
          { id: 'question', kind: 'question', text: '', question: { requestId: 'scope', turnId: 'turn', delivery: 'blocking', status: 'pending', questions: [{ id: 'scope', header: '검토 범위', question: '어떤 내용을 검토할까요?', isOther: true, isSecret: false, options: [{ label: '전체 문서', description: '근거와 결론을 함께 확인합니다.' }] }] } }
        ] }] };
      return r.fulfill({ json: { submission: { id: body.submissionId, status: 'accepted', conversationId: conversation.id }, conversation } });
    }
    return r.fulfill({ json: r.request().method() === 'GET' && !r.request().url().includes('?id=') ? (conversation ? [conversation] : []) : conversation });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openPath(page, assistantFixture.document);
  const collapse = page.getByRole('button', { name: 'Collapse Explorer', exact: true });
  await collapse.focus(); await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Expand Explorer', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Expand Explorer', exact: true }).press('Enter');
  await expect(collapse).toBeFocused();
  const headerGeometry = async (selectors) => page.locator(selectors).evaluateAll(nodes => nodes.map(n => {
    const style = getComputedStyle(n), rect = n.getBoundingClientRect();
    return { bottom: rect.bottom, height: rect.height, border: style.borderBottom };
  }));
  const docked = await headerGeometry('.sidebar > .panel-header, .document-panel-header, .document-tab-row');
  expect(docked).toHaveLength(3);
  expect(await page.locator('.document-panel-header').evaluate(n => getComputedStyle(n).borderBottom)).toBe(docked[0].border);
  expect(docked.map(n => n.bottom)).toEqual(docked.map(() => docked[0].bottom));
  expect(docked.map(n => n.height)).toEqual(docked.map(() => docked[0].height));
  const sidebarInset = await page.locator('.sidebar').evaluate(n => {
    const row = n.querySelector('.sidebar-folder-name');
    return [n.querySelector('.panel-header h2').getBoundingClientRect().left, row.getBoundingClientRect().left + parseFloat(getComputedStyle(row).paddingLeft)];
  });
  expect(sidebarInset[0]).toBe(sidebarInset[1]);
  const trigger = page.locator('.assistant-trigger');
  await trigger.click();
  const panel = page.getByTestId('assistant-panel');
  await expect(panel.getByRole('textbox')).toBeEnabled();
  const assistant = await headerGeometry('.sidebar > .panel-header, .assistant-panel > .panel-header, .document-tab-row');
  expect(assistant).toHaveLength(3);
  expect(await panel.locator('.panel-header').evaluate(n => getComputedStyle(n).borderBottom)).toBe(assistant[0].border);
  expect(assistant.map(n => n.bottom)).toEqual(assistant.map(() => assistant[0].bottom));
  expect(assistant.map(n => n.height)).toEqual(assistant.map(() => assistant[0].height));
  const assistantInset = await panel.evaluate(n => {
    const context = n.querySelector('.assistant-context'), transcript = n.querySelector('.assistant-transcript');
    return [n.querySelector('.panel-header h2').getBoundingClientRect().left,
      context.getBoundingClientRect().left + parseFloat(getComputedStyle(context).paddingLeft),
      transcript.getBoundingClientRect().left + parseFloat(getComputedStyle(transcript).paddingLeft)];
  });
  expect(assistantInset).toEqual(assistantInset.map(() => assistantInset[0]));
  await page.setViewportSize({ width: 640, height: 1000 });
  await expect(panel).toHaveClass(/assistant-panel--overlay/);
  const overlay = await headerGeometry('.assistant-panel > .panel-header, .document-tab-row');
  expect(overlay[0].bottom).toBe(overlay[1].bottom);
  await expect(panel.getByRole('button', { name: 'Close assistant', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1000 });
  const capture = async (state) => {
    if (!screenshots) return;
    for (const [width, theme] of [[1440, 'light'], [1440, 'dark'], [640, 'light']]) {
      await page.evaluate(({ prefix, theme }) => { localStorage.setItem(prefix + '.uiLanguage', 'ko'); localStorage.setItem(prefix + '.theme', theme); }, { prefix: brand.storagePrefix, theme });
      await page.setViewportSize({ width, height: 1000 }); await page.reload();
      if (!await panel.isVisible()) await trigger.click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(panel.getByRole('textbox')).toBeEnabled();
      if (state === 'empty') {
        await panel.getByRole('button', { name: '비서 닫기', exact: true }).click();
        if (!await page.getByTestId('document-panel').isVisible()) await page.getByRole('button', { name: '개요', exact: true }).click();
        await expect(page.getByTestId('document-panel')).toBeVisible();
        await page.screenshot({ path: `docs/design/assets/panel-headers-assistant-1686/after-document-${width}-${theme}-ko.png`, mask: [page.locator('.activity-bar-status'), page.locator('.document-location'), page.locator('.sidebar-folder-header')] });
        await trigger.click();
      }
      if (state === 'history') { await panel.getByRole('button', { name: '대화 기록', exact: true }).click(); await expect(panel.locator('.assistant-history')).toBeVisible(); }
      if (state === 'work') { await expect(panel.locator('.assistant-step-group').first()).toBeVisible(); await panel.locator('.assistant-transcript').evaluate(el => el.scrollTop = 0); }
      expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await page.screenshot({ path: `docs/design/assets/panel-headers-assistant-1686/after-${state}-${width}-${theme}-ko.png`, mask: [page.locator('.activity-bar-status'), page.locator('.document-location'), page.locator('.sidebar-folder-header')] });
      if (width === 640 && state === 'empty') {
        await panel.getByRole('button', { name: '비서 닫기', exact: true }).click();
        await page.getByRole('button', { name: '탐색기 펼치기', exact: true }).click();
        await page.screenshot({ path: `docs/design/assets/panel-headers-assistant-1686/after-explorer-640-light-ko.png`, mask: [page.locator('.activity-bar-status'), page.locator('.document-location'), page.locator('.sidebar-folder-header')] });
      }
    }
    await page.evaluate(prefix => { localStorage.setItem(prefix + '.uiLanguage', 'en'); localStorage.setItem(prefix + '.theme', 'light'); }, brand.storagePrefix);
    await page.setViewportSize({ width: 1440, height: 1000 }); await page.reload();
    if (!await panel.isVisible()) await trigger.click();
    await expect(panel.getByRole('textbox')).toBeEnabled();
  };
  await capture('empty');
  await panel.getByRole('textbox').fill('Review'); await panel.getByRole('button', { name: 'Send message', exact: true }).click();
  {
    const header = panel.locator('.assistant-step-group > summary');
    await expect(header).toContainText('9 tool calls');
    await expect(header).toContainText('1 failed · 1 declined');
    await expect(header.locator('[data-state=active]')).toHaveCount(3);
    await expect(header.locator('[data-state=failed]')).toHaveCount(2);
    const firstStep = panel.locator('.assistant-steps[data-kind=tool]').first();
    await expect(firstStep).toBeHidden();
    await header.press('Enter');
    await expect(firstStep).toBeVisible();
    const labels = ['', '', 'Failed', 'Declined', 'Stopped', 'In progress', 'In progress', 'In progress', 'Unknown status'];
    for (const [i, label] of labels.entries()) {
      const row = panel.locator('.assistant-steps[data-kind=tool]').nth(i), status = row.locator('.screen-status');
      if (i < 2) { await expect(row).toHaveAttribute('data-status', statuses[i]); await expect(status).toHaveCount(0); continue; }
      await expect(status).toHaveText(label);
      await expect(status).toHaveAttribute('data-tone', [2, 3].includes(i) ? 'error' : [5, 6, 7].includes(i) ? 'progress' : 'neutral');
      await expect(status.locator('svg')).toHaveCount([5, 6, 7].includes(i) ? 1 : 0);
    }
    const colors = await panel.locator('.assistant-steps[data-kind=tool]').nth(2).locator('summary').evaluate(el => [getComputedStyle(el.querySelector('.type-helper')).color, getComputedStyle(el.querySelector('.screen-status')).color]);
    expect(colors[0]).not.toEqual(colors[1]);
    await header.press('Space');
    await expect(firstStep).toBeHidden();
    const tools = conversation.turns[0].items.filter(item => item.kind === 'tool');
    for (const tool of tools) if (['pending', 'inProgress', 'running'].includes(tool.status)) tool.status = 'completed';
    await expect(header.locator('[data-state=active]')).toHaveCount(0);
    await expect(header.locator('.assistant-work-failed')).toHaveText('1 failed · 1 declined');
    tools.find(tool => tool.status === 'failed').status = 'completed';
    await expect(header.locator('.assistant-work-failed')).toHaveText('1 declined');
  }
  await capture('work'); await capture('history');
  // #3028: work replaces itself on one line, folds when the answer settles, and never moves what is being read.
  {
    const turn = conversation.turns[0], transcript = panel.locator('.assistant-transcript');
    const step = (id, status = 'completed') => ({ id, kind: 'tool', text: `node ${id}.js`, status, work: { kind: 'execute', detail: 'ok' } });
    const say = (id, text, phase) => ({ id, kind: 'assistant', text, phase });
    const group = panel.locator('.assistant-step-group').last(), header = group.locator(':scope > summary');
    turn.items = [turn.items[0], say('plan', 'First I compare the totals.', 'commentary'), step('compare', 'failed'), step('check', 'inProgress')];
    await expect(panel.locator('.assistant-say')).toHaveText('First I compare the totals.');
    await expect(header.locator('.assistant-work-label')).toHaveText('node check.js');
    await expect(group).not.toHaveAttribute('open');
    await expect(panel.locator('.assistant-progress')).toHaveClass(/sr-only/);
    await header.focus(); await page.keyboard.press('Enter');
    await expect(panel.locator('.assistant-note')).toBeVisible();
    // Text without a phase takes the answer's place at once, so settling changes nothing under it.
    turn.items[3].status = 'completed';
    turn.items.push(say('answer', 'The totals match.\n\n' + 'Each month was compared.\n\n'.repeat(40)));
    const reply = panel.locator('.assistant-reply');
    await expect(reply).toContainText('The totals match.');
    await expect(panel.locator('.assistant-say')).toHaveCount(0);
    // #3061: the answer lies on the panel's one ground and starts where the work line starts.
    await expect(reply).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(panel.locator('.assistant-reading')).toHaveCSS('background-color', await panel.evaluate(el => getComputedStyle(el).backgroundColor));
    expect((await reply.boundingBox()).x).toBe((await panel.locator('.assistant-work').last().boundingBox()).x);
    await expect(reply.locator('p')).toHaveCount(41);
    await expect(panel.getByRole('button', { name: 'Copy answer', exact: true })).toHaveCount(0);
    // Reading above the end: neither the scroll position nor the text under it moves when the turn ends.
    await transcript.hover(); await page.mouse.wheel(0, -300);
    await expect(panel.getByRole('button', { name: /Jump to bottom$/ })).toBeVisible();
    const place = () => reply.locator('p').nth(20).evaluate(el => { const box = el.getBoundingClientRect(); return [box.x, box.y, getComputedStyle(el).fontSize]; });
    let before = await place();
    await expect.poll(async () => { const now = await place(), same = String(now) === String(before); before = now; return same; }).toBe(true);
    turn.status = 'completed';
    await expect(panel.getByRole('button', { name: 'Copy answer', exact: true })).toBeVisible();
    await expect(reply).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    expect(await place()).toEqual(before);
    await expect(group, 'An opened group outlives the turn').toHaveAttribute('open', '');
    await expect(header).toContainText('Ran 2 commands · 1 failed');
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await panel.getByRole('button', { name: 'Copy answer', exact: true }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain('The totals match.');
    expect(copied).not.toContain('First I compare the totals.');
    // A later step turns that text into commentary, and a stopped turn still shows its last text.
    turn.status = 'inProgress'; turn.items[4].text = 'Now I write the note.'; turn.items.push(step('write', 'inProgress'));
    await expect(reply).toHaveCount(0);
    await expect(panel.locator('.assistant-say')).toHaveText('Now I write the note.');
    turn.status = 'interrupted';
    await expect(reply).toHaveText('Now I write the note.');
    await expect(panel.getByText('Stopped', { exact: true }).filter({ visible: true }).last()).toBeVisible();
    await expect(group).toHaveAttribute('open', '');
  }
}
