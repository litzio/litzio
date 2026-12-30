async (page, { modelMenu, expect, openPath, assistantFixture, screenshots, brand, activeDocument }) => {
  const settings = { provider: 'codex', permissionMode: 'opened-folders', model: 'gpt-6.1-sol', reasoningEffort: 'medium' };
  const model = { id: 'sol', model: 'gpt-6.1-sol', displayName: 'GPT Sol', description: 'General model', defaultReasoningEffort: 'medium', supportedReasoningEfforts: ['medium', 'high'].map(reasoningEffort => ({ reasoningEffort })) };
  const copilotOptions = { reasoningEffortSource: 'cli', currentMode: 'agent', modes: [{ id: 'agent', name: 'Agent', description: '' }, { id: 'plan', name: 'Plan', description: '' }] };
  const copilotModels = ['auto', 'copilot-model'].map(id => ({ id, model: id, displayName: id === 'auto' ? 'Auto' : 'Copilot fixture model', description: '', supportedReasoningEfforts: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map(reasoningEffort => ({ reasoningEffort })), defaultReasoningEffort: 'medium' }));
  const sent = [], pastedPaths = [];
  const conversations = new Map(), activities = new Map(), receipts = new Map();
  let selected, resumeFailure = false, copilotUnavailable = false;
  await page.route('**/api/assistant/settings*', route => route.fulfill({ json: settings }));
  await page.route('**/api/assistant/models*', route => {
    const copilot = route.request().url().includes('provider=copilot');
    return route.fulfill({ json: copilot
      ? { provider: 'copilot', copilot: copilotOptions, models: copilotModels }
      : { provider: 'codex', fullAccessAllowed: false, models: [model] } });
  });
  await page.route('**/api/assistant/diagnostics*', route => {
    const copilot = route.request().url().includes('provider=copilot');
    return route.fulfill({ json: copilot
      ? { provider: 'copilot', connected: !copilotUnavailable, error: copilotUnavailable ? 'Fixture Copilot is unavailable.' : undefined }
      : { provider: 'codex', connected: true, account: { type: 'chatgpt' } } });
  });
  await page.route('**/api/assistant/conversations*', async route => {
    const request = route.request();
    if (request.method() === 'POST') {
      const body = request.postDataJSON();
      if (body.action === 'upload-image') {
        expect(body.id, 'The Host must not bind an unsent clipboard image to the current conversation').toBeUndefined();
        expect(body.mime).toBe('image/png');
        expect(body.data.length).toBeGreaterThan(0);
        const name = 'clipboard-00000000-0000-4000-8000-000000000001.png';
        const path = 'C:/assistant/attachments/' + name;
        pastedPaths.push(path);
        return route.fulfill({ json: { path, name, kind: 'image', pastedImage: true } });
      }
      if (['rename', 'archive', 'unarchive'].includes(body.action)) {
        const entry = conversations.get(body.id);
        if (body.action === 'rename') entry.title = body.title.trim();
        else if (body.action === 'archive') entry.archivedAt = 1793600000000; else delete entry.archivedAt;
        const { turns, tokenUsage, ...info } = entry;
        return route.fulfill({ json: info });
      }
      if (body.action === 'resume') {
        if (resumeFailure || !conversations.has(body.id)) return route.fulfill({ status: 404, json: { error: 'Conversation was not found.' } });
        if (copilotUnavailable && conversations.get(body.id).provider === 'copilot') return route.fulfill({ status: 503, json: { error: 'Fixture Copilot is unavailable.' } });
        // A loaded Copilot conversation resumes from Host memory on the same connection.
        selected = conversations.get(body.id);
      }
      if (body.action === 'send') {
        sent.push(body);
        selected = conversations.get(body.id) ?? {
          ...settings, id: 'history-new-thread', title: body.message, folders: body.folders,
          createdAt: 1793590000000, turns: [],
        };
        conversations.set(selected.id, selected);
        delete selected.archivedAt;
        selected.updatedAt = Math.max(...Array.from(conversations.values(), entry => entry.updatedAt ?? 0)) + 1;
        const user = {
          id: 'user-' + sent.length, kind: 'user', userMessageSource: 'provider-history',
          text: body.message, submissionId: body.submissionId,
          references: (body.references ?? []).map(path => ({
            path, name: path.split('/').pop(), kind: 'image', pastedImage: true,
          })),
        };
        selected.turns.push({ id: 'turn-' + sent.length, status: 'inProgress', items: [user] });
        const receipt = {
          submission: { id: body.submissionId, status: 'accepted', conversationId: selected.id, itemId: user.id },
          conversation: selected,
        };
        receipts.set(body.submissionId, receipt);
        return route.fulfill({ json: receipt });
      }
      return route.fulfill({ json: selected });
    }
    const submissionId = decodeURIComponent((request.url().split('?submissionId=')[1] ?? '').split('&')[0]);
    const id = decodeURIComponent((request.url().split('?id=')[1] ?? '').split('&')[0]);
    if (submissionId) return route.fulfill({ json: receipts.get(submissionId) });
    if (id) return route.fulfill({ json: conversations.get(id) });
    const provider = /[?&]provider=([^&]+)/.exec(request.url())?.[1];
    const entries = [...conversations.values()].filter(entry => !provider || entry.provider === provider)
      .sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || a.id.localeCompare(b.id));
    return route.fulfill({ json: entries.map(({ turns, ...info }) => ({ ...info, activity: activities.get(info.id) })) });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openPath(page, assistantFixture.document);
  await page.evaluate(prefix => {
    localStorage.setItem(prefix + '.uiLanguage', 'ko');
    localStorage.setItem(prefix + '.theme', 'dark');
    localStorage.removeItem(prefix + '.assistantConversation.v2');
    localStorage.removeItem(prefix + '.assistantConversationSeen.v1');
  }, brand.storagePrefix);
  await page.reload();
  const panel = page.getByTestId('assistant-panel');
  const historyBase = { ...settings, createdAt: 1793590000000, turns: [] };
  const restoredTurn = {
    id: 'history-older-turn', status: 'completed', items: [{
      id: 'history-older-user', kind: 'user', text: 'What changed in the current document?',
      references: [{ path: assistantFixture.document, name: 'document.md', kind: 'file' }],
    }],
  };
  const historyEntries = [
    { ...historyBase, id: 'history-older', provider: 'codex', title: '문서 구조와 검토 계획 정리', folders: ['/fixture/연구 보고서', '/fixture/검토 자료'], updatedAt: 1793590000000, turns: [restoredTurn],
      workflow: { workflowId: 'document-review', workflowName: '문서 검토', runId: 'a134dbec-f556-44cb-90cf-ca531e9886aa', stepId: 'summary' } },
    { ...historyBase, id: 'history-newer', provider: 'copilot', title: '실험 결과 표와 다음 작업 확인', folders: ['/fixture/Experiment'], updatedAt: 1793593600000,
      model: 'copilot-model', reasoningEffort: 'high', permissionMode: 'read-only', copilot: copilotOptions, turns: [] },
  ];
  // The synthetic Host lists the newest insertion first; this older entry stays last.
  conversations.set('history-weekly', { ...historyBase, id: 'history-weekly', provider: 'codex', title: '주간 보고 초안', folders: ['/fixture/주간'], updatedAt: 1793580000000, turns: [] });
  for (const entry of historyEntries) conversations.set(entry.id, entry);
  await page.getByRole('button', { name: /^비서(?: — |$)/ }).click();
  await expect(panel.getByRole('textbox')).toBeEnabled();
  await panel.getByRole('button', { name: '대화 기록' }).click();
  const history = panel.locator('.assistant-history');
  const rows = history.locator('.assistant-history-row');
  // The row menu trigger is named after the title too; the open button also names the provider.
  const older = rows.filter({ hasText: '문서 구조와 검토 계획 정리' }).getByRole('button', { name: /Codex/ });
  const newer = rows.filter({ hasText: '실험 결과 표와 다음 작업 확인' }).getByRole('button', { name: /GitHub Copilot/ });
  await expect(older).toBeEnabled();
  await expect(history.getByRole('heading')).toHaveCSS('font-weight', '600');
  await expect(older.locator('strong')).toHaveCSS('font-weight', '400');
  const search = history.getByRole('textbox', { name: '대화 기록 검색' });
  const workflowTooltip = page.getByText('업무 흐름 문서 검토 · 단계 summary · 실행 a134dbec-f556-44cb-90cf-ca531e9886aa', { exact: true });
  await search.focus();
  await page.keyboard.press('Tab');
  await older.focus();
  await expect(workflowTooltip).toBeVisible();
  await search.focus();
  await search.hover();
  if (screenshots) {
    const viewport = page.viewportSize(), themeBeforeCapture = await page.locator('html').getAttribute('data-theme');
    const capture = async (theme, state) => {
      await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, theme);
      await panel.screenshot({ path: `tmp/assistant-history/${state}-1440-${theme}.png` });
    };
    await page.setViewportSize({ width: 1440, height: 1000 });
    await capture('light', 'list');
    await capture('dark', 'list');
    for (const theme of ['light', 'dark']) {
      await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, theme);
      await older.hover();
      await expect(workflowTooltip).toBeVisible();
      await page.screenshot({ path: `tmp/assistant-history/workflow-1440-${theme}.png`,
        style: '.activity-bar-status, .document-location, .sidebar-folder-header { visibility: hidden !important; }' });
      await search.hover();
    }
    await search.fill('experiment');
    await capture('light', 'search');
    await search.clear();
    await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, themeBeforeCapture);
    await page.setViewportSize(viewport);
  }
  await expect(rows.first()).toContainText('실험 결과 표와 다음 작업 확인');
  await expect(newer).toContainText('GitHub Copilot');
  await expect(older).toContainText('Codex');
  await search.fill('EXPERiment');
  await expect(rows).toHaveCount(1);
  await expect(newer).toBeVisible();
  await search.fill('검토 계획');
  await expect(rows).toHaveCount(1);
  await expect(older).toBeVisible();
  await search.fill('찾을 수 없는 기록');
  await expect(rows).toHaveCount(0);
  await expect(history.getByText('일치하는 대화가 없습니다', { exact: true })).toBeVisible();
  await search.clear();
  await expect(older.locator('small')).toHaveText('연구 보고서 · 검토 자료');
  await expect(older.locator('small')).toHaveAttribute('title', historyEntries[0].folders.join('\n'));
  await expect(older.locator('time')).toHaveAttribute('datetime', new Date(historyEntries[0].updatedAt).toISOString());
  // #2337: rows show each conversation's state and activity, the Activity bar item shows other conversations while the panel is open,
  // seeing a finished turn clears it across reloads, and list reads keep the search, row menu and focus.
  const stateBase = { provider: 'codex', permissionMode: 'opened-folders', model: 'gpt-6.1-sol', reasoningEffort: 'medium', folders: [], createdAt: 1793570000000 };
  const stateEntries = [
    { id: 'state-waiting', title: '자료 검토 요청', turns: [] },
    { id: 'state-failed', title: '표 정리', turns: [{ id: 'turn-f1', status: 'failed', error: '공급자 연결이 끊겼습니다.', items: [{ id: 'f-user', kind: 'user', text: '표를 정리해 주세요.' }] }] },
    { id: 'state-working', title: '용어 확인', turns: [] },
    { id: 'state-unread', title: '요약 작성', turns: [{ id: 'turn-u1', status: 'completed', items: [{ id: 'u-user', kind: 'user', text: '요약해 주세요.' }, { id: 'u-answer', kind: 'assistant', text: '요약을 문서 머리에 정리했습니다.' }] }] },
    { id: 'state-quiet', title: '지난 메모', turns: [] },
  ];
  stateEntries.forEach((entry, index) => conversations.set(entry.id, { ...stateBase, ...entry, updatedAt: 1793575000000 - index }));
  const shownTrigger = page.getByRole('button', { name: /^비서(?: — |$)/ });
  const historyButton = panel.getByRole('button', { name: '대화 기록', exact: true });
  const rosterViewport = page.viewportSize();
  await page.setViewportSize({ width: 1440, height: 1000 });
  const roster = page.getByTestId('assistant-roster');
  const rosterRow = title => roster.locator('.assistant-roster-open').filter({ hasText: title });
  const rosterMark = title => rosterRow(title).locator('.assistant-history-mark');
  const bar = page.getByTestId('activity-bar');
  const assistantItem = bar.locator('[data-activity-id="assistant"]'), explorerItem = bar.locator('[data-activity-id="explorer"]');
  const sidebar = page.getByTestId('sidebar'), files = page.locator('#sidebar-files');
  await shownTrigger.click();
  await expect(panel).toBeHidden();
  // #2351: the Activity bar's Assistant item shows the roster as the Sidebar's view and Explorer brings the
  // folders back; the item of the shown view closes the Sidebar, and a closed Sidebar opens on the chosen view.
  await expect(assistantItem).toHaveAccessibleName('비서 명단 펼치기');
  await assistantItem.click();
  await expect(roster).toBeVisible();
  await expect(files).toBeHidden();
  await expect(assistantItem).toHaveAttribute('aria-expanded', 'true');
  await expect(explorerItem).toHaveAttribute('aria-expanded', 'false');
  await explorerItem.click();
  await expect(files).toBeVisible();
  await expect(roster).toBeHidden();
  await explorerItem.click();
  await expect(sidebar).toBeHidden();
  await assistantItem.click();
  await expect(roster).toBeVisible();
  activities.set('state-working', { status: 'inProgress', summary: 'Run command' });
  await expect(rosterMark('용어 확인')).toHaveAttribute('data-state', 'working');
  await expect(assistantItem.locator('.assistant-status')).toHaveAttribute('data-status', 'working');
  await assistantItem.click();
  await expect(sidebar).toBeHidden();
  // With the Sidebar and the panel closed, the item still follows the conversations, and a list read leaves the
  // document focused.
  await page.getByTestId('view-visual').click();
  const editing = activeDocument(page).locator('.tiptap[contenteditable="true"]');
  await editing.press('End');
  await page.keyboard.insertText(' 임시 메모');
  activities.set('state-waiting', { status: 'waitingForUser', summary: '어느 폴더를 먼저 볼까요?' });
  await expect(assistantItem).toHaveAccessibleName('비서 명단 펼치기 — 확인·답변 필요');
  await expect(assistantItem.locator('.assistant-status')).toHaveAttribute('data-status', 'attention');
  await expect(editing).toBeFocused();
  if (screenshots) {
    const viewport = page.viewportSize(), themeBefore = await page.locator('html').getAttribute('data-theme');
    const captureStates = async name => {
      for (const [width, height] of [[1920, 1080], [1440, 900]]) {
        await page.setViewportSize({ width, height });
        for (const theme of ['light', 'dark']) {
          await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, theme);
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({ path: `tmp/assistant-status-2367/${name}-${width}-${theme}.png`,
            style: '.activity-bar-status, .document-location, .sidebar-folder-header { visibility: hidden !important; }' });
        }
      }
    };
    await captureStates('attention');
    const waiting = activities.get('state-waiting');
    activities.delete('state-waiting');
    await expect(assistantItem.locator('.assistant-status')).toHaveAttribute('data-status', 'working');
    await captureStates('working');
    activities.set('state-waiting', waiting);
    await expect(assistantItem.locator('.assistant-status')).toHaveAttribute('data-status', 'attention');
    await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, themeBefore);
    await page.setViewportSize(viewport);
  }
  await page.keyboard.press('Control+z');
  // #2367: tab full screen hides the Activity bar, so the title-strip button carries the status there, and only there.
  const titleAssistant = page.locator('.title-actions .assistant-trigger');
  await page.keyboard.press('F11');
  await expect(bar).toBeHidden();
  await expect(titleAssistant).toHaveAccessibleName('비서 — 확인·답변 필요');
  await expect(titleAssistant).toHaveAttribute('data-status', 'attention');
  await expect(titleAssistant.locator('.assistant-status')).toBeVisible();
  if (screenshots) {
    const viewport = page.viewportSize(), themeBefore = await page.locator('html').getAttribute('data-theme');
    await page.setViewportSize({ width: 1920, height: 1080 });
    for (const theme of ['light', 'dark']) {
      await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, theme);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `tmp/assistant-status-2367/fullscreen-attention-1920-${theme}.png` });
    }
    await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, themeBefore);
    await page.setViewportSize(viewport);
  }
  await page.keyboard.press('F11');
  await expect(bar).toBeVisible();
  await expect(titleAssistant).toHaveAccessibleName('비서');
  await expect(titleAssistant.locator('.assistant-status')).toHaveCount(0);
  await expect(assistantItem.locator('.assistant-status')).toHaveAttribute('data-status', 'attention');
  activities.delete('state-working');
  activities.delete('state-waiting');
  await expect(assistantItem.locator('.assistant-status')).toHaveCount(0);
  // The Sidebar remembers its view: leaving and re-entering the docked layout shows the roster again.
  await assistantItem.click();
  await page.setViewportSize({ width: 640, height: 1000 });
  await expect(sidebar).toBeHidden();
  // In the narrow overlay, Escape in the roster closes it and returns focus to the Assistant item.
  await assistantItem.click();
  await rosterRow('지난 메모').focus();
  await page.keyboard.press('Escape');
  await expect(sidebar).toBeHidden();
  await expect(assistantItem).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(roster).toBeVisible();
  await expect(assistantItem).toHaveAttribute('aria-expanded', 'true');
  await shownTrigger.click();
  await expect(panel.getByRole('textbox')).toBeEnabled();
  await expect(history).toBeHidden();
  await expect(shownTrigger).toHaveAttribute('aria-expanded', 'true');
  await expect(assistantItem.locator('.assistant-status')).toHaveCount(0);
  activities.set('state-waiting', { status: 'waitingForUser', summary: '어느 폴더를 먼저 볼까요?' });
  await expect(assistantItem, 'Another conversation waiting shows while the panel is open').toHaveAccessibleName('비서 명단 접기 — 확인·답변 필요');
  activities.set('state-failed', { status: 'failed', turnId: 'turn-f1', summary: '공급자 연결이 끊겼습니다.' });
  activities.set('state-working', { status: 'inProgress', summary: 'Run command' });
  activities.set('state-unread', { status: 'completed', turnId: 'turn-u1', summary: '요약을 문서 머리에 정리했습니다.' });
  await historyButton.click();
  await expect(assistantItem.locator('.assistant-status'), 'The open history list shows the states itself').toHaveCount(0);
  const stateRow = title => rows.filter({ hasText: title });
  const stateOpen = title => stateRow(title).locator('.assistant-history-open');
  await expect(stateRow('자료 검토 요청').locator('.assistant-history-mark')).toHaveAttribute('data-state', 'waiting');
  await expect(stateOpen('자료 검토 요청')).toHaveAccessibleName(/확인·답변 필요/);
  await expect(stateRow('자료 검토 요청').locator('.assistant-history-activity')).toHaveText('어느 폴더를 먼저 볼까요?');
  await expect(stateRow('표 정리').locator('.assistant-history-mark')).toHaveAttribute('data-state', 'failed');
  await expect(stateRow('표 정리').locator('.assistant-history-activity')).toHaveText('실패 · 공급자 연결이 끊겼습니다.');
  await expect(stateRow('용어 확인').locator('.assistant-history-mark')).toHaveAttribute('data-state', 'working');
  await expect(stateOpen('용어 확인')).toHaveAccessibleName(/작업 중…/);
  await expect(stateRow('용어 확인').locator('.assistant-history-activity'), 'Host work names are translated').toHaveText('명령 실행');
  await expect(stateRow('요약 작성').locator('.assistant-history-mark')).toHaveAttribute('data-state', 'unread');
  await expect(stateOpen('요약 작성')).toHaveAccessibleName(/완료 \(읽지 않음\)/);
  await expect(stateRow('요약 작성').locator('.assistant-history-activity')).toHaveText('요약을 문서 머리에 정리했습니다.');
  await expect(stateRow('지난 메모').locator('.assistant-history-mark')).not.toHaveAttribute('data-state');
  await expect(stateRow('지난 메모').locator('.assistant-history-activity')).toHaveCount(0);
  const titleStart = async title => (await stateRow(title).locator('strong').boundingBox()).x;
  expect(await titleStart('지난 메모'), 'A quiet row keeps the title start of a marked row').toBe(await titleStart('자료 검토 요청'));
  // The roster is one list of every conversation not archived, in the history's (Host) order whatever the states.
  const historyTitles = await rows.locator('strong').allInnerTexts();
  expect(historyTitles.length, 'More conversations than the roster once capped').toBeGreaterThan(5);
  expect(historyTitles[0], 'A quiet conversation leads the Host order').toBe('실험 결과 표와 다음 작업 확인');
  await expect(roster.locator('.assistant-roster-open .sidebar-tree-name')).toHaveText(historyTitles);
  await expect(roster.getByRole('heading')).toHaveText(['비서']);
  const quietRosterRow = rosterRow('지난 메모');
  await expect(quietRosterRow).toHaveAccessibleName('지난 메모');
  await expect(quietRosterRow.locator('svg.lucide-message-square[aria-hidden="true"]')).toBeVisible();
  if (screenshots) {
    const themeBefore = await page.locator('html').getAttribute('data-theme');
    for (const theme of ['light', 'dark']) {
      await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, theme);
      await panel.screenshot({ path: `tmp/assistant-history/states-1440-${theme}.png` });
    }
    await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, themeBefore);
  }
  // A refresh during a search, an open row menu or a focused search field leaves them as they are.
  await search.fill('정리');
  await expect(stateRow('용어 확인')).toHaveCount(0);
  await stateRow('표 정리').getByRole('button', { name: '표 정리 더 보기' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['이름 변경…', '보관']);
  activities.set('state-failed', { status: 'failed', turnId: 'turn-f1', summary: '공급자 연결이 다시 끊겼습니다.' });
  await expect(stateRow('표 정리').locator('.assistant-history-activity')).toHaveText('실패 · 공급자 연결이 다시 끊겼습니다.');
  await expect(page.getByRole('menuitem'), 'The row menu stays open through a refresh').toHaveText(['이름 변경…', '보관']);
  await expect(search).toHaveValue('정리');
  await page.keyboard.press('Escape');
  await search.focus();
  activities.set('state-working', { status: 'inProgress', summary: 'Edit files' });
  await search.fill('');
  await expect(stateRow('용어 확인').locator('.assistant-history-activity')).toHaveText('파일 편집');
  await expect(search).toBeFocused();
  // Quick switch shares the window list even when both Assistant surfaces are closed.
  await shownTrigger.click();
  await assistantItem.click();
  await expect(sidebar).toBeHidden();
  await expect(panel).toBeHidden();
  await page.keyboard.press('Control+Shift+F7');
  const switcher = page.getByRole('dialog', { name: '비서 전환', exact: true });
  const switchQuery = switcher.getByRole('combobox');
  const switchRows = switcher.getByRole('option');
  await expect(switchQuery).toBeFocused();
  await expect(switchRows.first()).toHaveAccessibleName('자료 검토 요청');
  await expect(switchRows.nth(1)).toHaveAccessibleName('표 정리');
  await expect(switchRows.nth(2)).toHaveAccessibleName('용어 확인');
  await expect(switchRows.nth(3)).toHaveAccessibleName('요약 작성');
  await page.keyboard.press('Enter');
  await expect(switcher).toBeHidden();
  await expect(panel.getByRole('textbox')).toBeFocused();
  await expect.poll(() => page.evaluate(prefix => localStorage.getItem(prefix + '.assistantConversation.v2'), brand.storagePrefix)).toBe('state-waiting');
  await shownTrigger.click();
  await page.keyboard.press('Control+Shift+F7');
  await expect(switchRows.first()).toHaveAccessibleName('자료 검토 요청');
  await switchQuery.fill('정리');
  await expect(switchRows.first()).toHaveAccessibleName('표 정리');
  const failedRowId = await switchRows.first().getAttribute('id');
  await expect(switchQuery).toHaveAttribute('aria-activedescendant', failedRowId);
  activities.set('history-older', { status: 'waitingForUser', summary: '어떤 부분을 정리할까요?' });
  activities.set('state-failed', { status: 'completed', turnId: 'turn-f2', summary: '표 검토를 마쳤습니다.' });
  await expect(switchRows.nth(1).locator('.assistant-history-mark')).toHaveAttribute('data-state', 'waiting');
  await expect(switchRows.first().locator('.assistant-history-mark')).toHaveAttribute('data-state', 'unread');
  await expect(switchQuery).toHaveValue('정리');
  await expect(switchQuery).toHaveAttribute('aria-activedescendant', failedRowId);
  activities.delete('history-older');
  const longActivity = '표의 열 머리글과 행별 합계를 확인하고 각 항목에 빠진 설명을 보완했습니다. '.repeat(5).trim();
  activities.set('state-failed', { status: 'failed', turnId: 'turn-f1', summary: longActivity });
  await expect(switchRows.first().locator('.command-center-result-detail')).toHaveText(`실패 · ${longActivity}`);
  if (screenshots) {
    const viewport = page.viewportSize(), themeBefore = await page.locator('html').getAttribute('data-theme');
    const capture = (name) => page.screenshot({
      path: `tmp/assistant-switch-2345/${name}.png`,
      style: '.activity-bar-status, .document-location, .sidebar-folder-header { visibility: hidden !important; }',
    });
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.locator('html').evaluate(html => { html.dataset.theme = 'light'; });
    await switchQuery.clear();
    await page.evaluate(() => document.fonts.ready);
    await capture('1920-light');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('html').evaluate(html => { html.dataset.theme = 'dark'; });
    await capture('1440-dark');
    await switchQuery.fill('자료');
    await expect(switchRows).toHaveCount(1);
    await capture('1440-dark-search');
    await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, themeBefore);
    await page.setViewportSize(viewport);
  }
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Slash');
  const generalSearch = page.getByRole('dialog', { name: '커맨드 센터', exact: true });
  await expect(generalSearch.getByRole('combobox')).toBeFocused();
  await expect(generalSearch.getByRole('option', { name: '자료 검토 요청', exact: true })).toHaveCount(0);
  await generalSearch.getByRole('combobox').fill('자료 검토');
  await expect(generalSearch.getByRole('group', { name: '대화', exact: true }).getByRole('option')).toHaveAccessibleName('자료 검토 요청');
  await generalSearch.getByRole('combobox').fill('> 비서');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Control+Shift+F7');
  await expect(switchQuery).toBeFocused();
  await expect(switchQuery).toHaveValue('');
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('textbox')).toBeFocused();
  await expect.poll(() => page.evaluate(prefix => localStorage.getItem(prefix + '.assistantConversation.v2'), brand.storagePrefix)).toBe('state-waiting');
  await shownTrigger.click();
  await page.keyboard.press('Control+Slash');
  await generalSearch.getByRole('combobox').fill('> 비서 전환');
  await generalSearch.getByRole('option', { name: '비서 전환', exact: true }).click();
  await expect(switchQuery).toBeFocused();
  await expect(switchQuery).toHaveValue('');
  await page.keyboard.press('Escape');
  await assistantItem.click();
  await expect(roster).toBeVisible();
  activities.set('state-failed', { status: 'failed', turnId: 'turn-f1', summary: '공급자 연결이 다시 끊겼습니다.' });
  // Seeing a finished turn reads it; waiting and working stay until they end.
  await expect(rosterRow('요약 작성')).toBeVisible();
  await rosterRow('요약 작성').press('Space');
  await expect(panel.getByText('요약을 문서 머리에 정리했습니다.', { exact: true })).toBeVisible();
  await expect(rosterRow('요약 작성')).toHaveAttribute('aria-current', 'page');
  await expect(rosterMark('요약 작성')).not.toHaveAttribute('data-state');
  await historyButton.click();
  await expect(stateRow('요약 작성').locator('.assistant-history-mark')).not.toHaveAttribute('data-state');
  await stateOpen('표 정리').click();
  await expect(panel.getByText('공급자 연결이 끊겼습니다.', { exact: true })).toBeVisible();
  await historyButton.click();
  await expect(stateRow('표 정리').locator('.assistant-history-mark')).not.toHaveAttribute('data-state');
  await expect(stateRow('표 정리').locator('.assistant-history-activity')).toHaveCount(0);
  await page.reload();
  await shownTrigger.click();
  await expect(panel.getByRole('textbox')).toBeEnabled();
  await historyButton.click();
  await expect(stateRow('자료 검토 요청').locator('.assistant-history-mark')).toHaveAttribute('data-state', 'waiting');
  await expect(stateRow('요약 작성').locator('.assistant-history-mark'), 'Read marks survive a reload').not.toHaveAttribute('data-state');
  await expect(stateRow('표 정리').locator('.assistant-history-mark')).not.toHaveAttribute('data-state');
  // The remaining rows below exercise rename and archive; return to a lasting conversation and drop these.
  await older.click();
  await expect(history).toBeHidden();
  for (const entry of stateEntries) { conversations.delete(entry.id); activities.delete(entry.id); }
  await historyButton.click();
  await expect(stateRow('지난 메모')).toHaveCount(0);
  await page.setViewportSize(rosterViewport);
  // #1810: the row menu and context menu rename, archive and unarchive; archived rows have their own list.
  const capture1810 = async (name, theme = 'light') => {
    if (!screenshots) return;
    const viewport = page.viewportSize(), themeBefore = await page.locator('html').getAttribute('data-theme');
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, theme);
    // Menus and the rename dialog render outside the panel; the sidebar footer names the Host account, so leave it out.
    const box = await panel.boundingBox(), clip = name === 'renaming' ? { x: 240, y: 0, width: 1200, height: 1000 } : box;
    await page.screenshot({ path: `tmp/assistant-history/${name}-1440-${theme}.png`, clip });
    await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, themeBefore);
    await page.setViewportSize(viewport);
  };
  const rowMenu = title => rows.filter({ hasText: title }).getByRole('button', { name: `${title} 더 보기` });
  await rowMenu('주간 보고 초안').click();
  await expect(page.getByRole('menuitem')).toHaveText(['이름 변경…', '보관']);
  await capture1810('row-menu');
  await page.getByRole('menuitem', { name: '이름 변경…' }).click();
  const renameDialog = page.getByRole('dialog', { name: '대화 이름 변경' });
  const conversationName = renameDialog.getByRole('textbox', { name: '대화 이름' });
  await expect(conversationName).toHaveValue('주간 보고 초안');
  await conversationName.fill('   ');
  await expect(renameDialog.getByRole('button', { name: '이름 변경', exact: true })).toBeDisabled();
  await conversationName.fill('  주간 보고 최종  ');
  await capture1810('renaming');
  await conversationName.press('Enter');
  await expect(renameDialog).toBeHidden();
  const weekly = rows.filter({ hasText: '주간 보고 최종' }).getByRole('button', { name: /Codex/ });
  await expect(weekly).toBeFocused();
  expect(conversations.get('history-weekly')).toMatchObject({ title: '주간 보고 최종', updatedAt: 1793580000000 });
  await weekly.click({ button: 'right' });
  await expect(page.getByRole('menuitem')).toHaveText(['이름 변경…', '보관']);
  await page.getByRole('menuitem', { name: '보관', exact: true }).click();
  await expect(weekly).toBeHidden();
  await expect(page.getByRole('dialog').filter({hasNot: panel}), 'Archiving asks no confirmation').toHaveCount(0);
  await expect(older).toBeVisible();
  const archivedToggle = history.getByRole('button', { name: '보관됨' });
  await archivedToggle.click();
  await expect(archivedToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(rows).toHaveCount(1);
  await expect(weekly).toBeVisible();
  await capture1810('archived');
  await capture1810('archived', 'dark');
  await search.fill('검토 계획');
  await expect(history.getByText('일치하는 대화가 없습니다', { exact: true })).toBeVisible();
  await search.clear();
  await rowMenu('주간 보고 최종').click();
  await expect(page.getByRole('menuitem')).toHaveText(['이름 변경…', '되살리기']);
  await page.getByRole('menuitem', { name: '되살리기' }).click();
  await expect(history.getByText('보관된 대화가 없습니다', { exact: true })).toBeVisible();
  await expect(search).toBeFocused();
  await archivedToggle.click();
  await expect(weekly).toBeVisible();
  // An archived conversation still opens for reading; sending to it returns it to the default list.
  await rowMenu('주간 보고 최종').click();
  await page.getByRole('menuitem', { name: '보관', exact: true }).click();
  await archivedToggle.click();
  await weekly.click();
  await expect(history).toBeHidden();
  const weeklyComposer = panel.getByRole('textbox', { name: '비서에게 메시지' });
  await weeklyComposer.fill('주간 보고 이어서');
  await weeklyComposer.press('Enter');
  await expect(panel.locator('.assistant-user').last()).toContainText('주간 보고 이어서');
  expect(conversations.get('history-weekly').archivedAt).toBeUndefined();
  await panel.getByRole('button', { name: '대화 기록' }).click();
  await expect(archivedToggle).toHaveAttribute('aria-pressed', 'false');
  await expect(rows.first()).toContainText('주간 보고 최종');
  await rowMenu('주간 보고 최종').click();
  await expect(page.getByRole('menuitem', { name: '보관', exact: true }), 'A responding conversation cannot be archived').toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await panel.getByRole('button', { name: '대화 기록' }).click();
  selected.turns.at(-1).status = 'completed';
  await expect(panel.getByRole('button', { name: '응답 중단' })).toBeHidden();
  // Archiving the shown conversation leaves a new empty conversation and keeps the draft.
  await weeklyComposer.fill('남겨 둘 초안');
  await panel.getByRole('button', { name: '대화 기록' }).click();
  await rowMenu('주간 보고 최종').click();
  await page.getByRole('menuitem', { name: '보관', exact: true }).click();
  await expect(weekly).toBeHidden();
  await panel.getByRole('button', { name: '대화 기록' }).click();
  await expect(panel.locator('.assistant-turn')).toHaveCount(0);
  await expect(weeklyComposer).toHaveValue('남겨 둘 초안');
  await weeklyComposer.fill('');
  // When the default provider's model list fails, the archived conversation still stops being the send target.
  await panel.getByRole('button', { name: '대화 기록' }).click();
  await newer.click();
  const composer = modelMenu(panel);
  await composer.open();
  await expect(composer.option('AI 공급자', 'Codex')).toBeDisabled();
  await composer.close();
  const failCodexModels = route => route.fulfill({ status: 503, json: { error: 'Fixture models unavailable.' } });
  await page.route('**/api/assistant/models?provider=codex*', failCodexModels);
  await panel.getByRole('button', { name: '대화 기록' }).click();
  await rowMenu('실험 결과 표와 다음 작업 확인').click();
  await page.getByRole('menuitem', { name: '보관', exact: true }).click();
  await expect(newer).toBeHidden();
  await expect(panel.getByRole('button', { name: '대화 기록', exact: true })).toHaveAccessibleDescription('Fixture models unavailable.');
  await expect(panel.getByRole('alert').filter({ hasText: 'Fixture models unavailable.' })).toBeVisible();
  await page.unroute('**/api/assistant/models?provider=codex*', failCodexModels);
  await panel.getByRole('button', { name: '대화 기록' }).click();
  await composer.open();
  await expect(composer.option('AI 공급자', 'Codex')).toBeEnabled();
  await composer.close();
  expect(await page.evaluate(prefix => localStorage.getItem(prefix + '.assistantConversation.v2'), brand.storagePrefix)).toBe(null);
  await panel.getByRole('button', { name: '대화 기록' }).click();
  await archivedToggle.click();
  await rowMenu('실험 결과 표와 다음 작업 확인').click();
  await page.getByRole('menuitem', { name: '되살리기' }).click();
  await archivedToggle.click();
  await older.click();
  await expect(older).toBeHidden();
  await expect(panel.getByRole('textbox')).toBeEnabled();
  expect(await page.evaluate(prefix => localStorage.getItem(prefix + '.assistantConversation.v2'), brand.storagePrefix)).toBe('history-older');
  await panel.getByRole('button', { name: '대화 기록' }).click();
  await panel.getByRole('button', { name: '비서 닫기' }).click();
  await page.getByRole('button', { name: /^비서(?: — |$)/ }).click();
  await expect(panel.getByRole('textbox')).toBeEnabled();
  expect(await panel.locator('.assistant-history').count(), 'Reopening returns to the conversation, not its history list').toBe(0);
  // A full page reload loses React state but preserves the selected older thread.
  await page.reload();
  await page.getByRole('button', { name: /^비서(?: — |$)/ }).click();
  await expect(panel.getByRole('textbox')).toBeEnabled();
  expect(selected.id).toBe('history-older');
  await expect(panel.getByText('What changed in the current document?', { exact: true })).toBeVisible();
  await expect(panel.locator('.assistant-user .assistant-reference').first()).toHaveText('document.md');
  // A cold opening that fails keeps the intended thread until New conversation is explicit.
  await panel.getByRole('button', { name: '비서 닫기' }).click();
  resumeFailure = true;
  await page.reload();
  await page.getByRole('button', { name: /^비서(?: — |$)/ }).click();
  await expect(panel.getByRole('textbox')).toBeEnabled();
  expect(await panel.locator('.assistant-turn').count()).toBe(0);
  await expect(panel.getByRole('button', { name: '대화 기록', exact: true })).toHaveAccessibleDescription('이전 대화를 다시 열지 못했습니다. 대화를 찾을 수 없습니다.');
  await expect(panel.getByRole('alert').filter({ hasText: '이전 대화를 다시 열지 못했습니다. 대화를 찾을 수 없습니다.' })).toBeVisible();
  expect(await page.evaluate(prefix => localStorage.getItem(prefix + '.assistantConversation.v2'), brand.storagePrefix)).toBe('history-older');
  await panel.getByRole('button', { name: '새 대화' }).click();
  expect(await page.evaluate(prefix => localStorage.getItem(prefix + '.assistantConversation.v2'), brand.storagePrefix)).toBe(null);
  resumeFailure = false;
  // Old local/remote pointers do not select a conversation in the new namespace.
  await page.evaluate(prefix => {
    localStorage.setItem(prefix + '.assistantConversation:local', 'history-older');
    localStorage.setItem(prefix + '.assistantConversation:remote', 'history-newer');
  }, brand.storagePrefix);
  await page.reload();
  await page.getByRole('button', { name: /^비서(?: — |$)/ }).click();
  await expect(panel.getByRole('textbox')).toBeEnabled();
  expect(await panel.locator('.assistant-turn').count()).toBe(0);
  expect(await page.evaluate(prefix => [localStorage.getItem(prefix + '.assistantConversation.v2'), localStorage.getItem(prefix + '.assistantConversation:local'), localStorage.getItem(prefix + '.assistantConversation:remote')], brand.storagePrefix)).toEqual([null, 'history-older', 'history-newer']);
  await panel.getByRole('button', { name: '대화 기록' }).click();
  await older.click();
  const koreanComposer = panel.getByRole('textbox', { name: '비서에게 메시지' });
  const pasteImages = composer => composer.evaluate(element => {
    const data = new DataTransfer();
    const canvas = document.createElement('canvas');
    canvas.width = 120; canvas.height = 80;
    const bytes = Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), char => char.charCodeAt(0));
    data.items.add(new File([bytes], 'image.png', { type: 'image/png' }));
    const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  });
  await koreanComposer.fill('Draft with an image');
  expect(await pasteImages(koreanComposer)).toBe(true);
  const draftImage = panel.getByRole('button', { name: '이미지 1 제거' });
  await expect(draftImage).toBeVisible();
  await panel.getByRole('button', { name: '새 대화' }).click();
  await expect(koreanComposer).toHaveValue('Draft with an image');
  await expect(draftImage).toBeVisible();
  await expect(panel.locator('.assistant-turn')).toHaveCount(0);
  const draftImagePath = pastedPaths.at(-1);
  await koreanComposer.press('Enter');
  await expect(panel.locator('.assistant-user')).toContainText('Draft with an image');
  expect(sent.at(-1).id).toBeUndefined();
  expect(sent.at(-1)).toMatchObject({ provider: 'codex', references: [draftImagePath] });
  selected.turns.at(-1).status = 'completed';
  await koreanComposer.fill('Draft for the next conversation');
  await panel.getByRole('button', { name: '대화 기록' }).click();
  copilotUnavailable = true;
  await search.fill('experiment');
  await newer.click();
  const unavailableCopilot = panel.getByRole('alert').filter({ hasText: 'Fixture Copilot is unavailable.' });
  await expect(newer).toHaveAccessibleDescription(/Fixture Copilot is unavailable/);
  await expect(unavailableCopilot.getByRole('button', { name: '비서 설정 열기' })).toBeVisible();
  await expect(search).toHaveValue('experiment');
  const koreanModel = modelMenu(panel);
  await expect(koreanModel.button, 'A failed selection cannot send through the previous provider').toHaveCount(0);
  copilotUnavailable = false;
  await newer.click();
  await expect(history).toBeHidden();
  await expect(koreanComposer).toBeFocused();
  await expect(koreanComposer).toHaveValue('Draft for the next conversation');
  await expect(koreanModel.effort).toHaveText('높음');
  await expect(panel.getByRole('button', { name: '권한 모드 설정' })).toHaveText('읽기 전용');
  await expect(koreanModel.name).toHaveText('Copilot fixture model');
  await koreanModel.open();
  await expect(koreanModel.option('AI 공급자', 'GitHub Copilot')).toHaveAttribute('aria-checked', 'true');
  await expect(koreanModel.option('AI 공급자', 'Codex')).toBeDisabled();
  await expect(koreanModel.option('모델', 'Auto')).toBeVisible();
  await koreanModel.close();
  await panel.getByRole('button', { name: '새 대화' }).click();
  await panel.getByRole('button', { name: '비서 닫기' }).click();
  await page.reload();
  await page.getByRole('button', { name: /^비서(?: — |$)/ }).click();
  await expect(panel.getByRole('textbox')).toBeEnabled();
  expect(await panel.locator('.assistant-turn').count(), 'Explicit New conversation survives reload').toBe(0);
  await panel.getByRole('button', { name: '비서 닫기' }).click();
  await page.evaluate(prefix => {
    for (const key of ['uiLanguage', 'theme', 'assistantConversation.v2', 'assistantConversationSeen.v1', 'assistantConversation:local', 'assistantConversation:remote']) {
      localStorage.removeItem(prefix + '.' + key);
    }
  }, brand.storagePrefix);
}
