async (page, { expect, openPath, assistantFixture, screenshots, brand }) => {
  // Conversation tabs (#2349): the steps a person takes, against a fixture Host whose turns end only when the test says so.
  const settings = { provider: 'codex', permissionMode: 'read-only', model: 'gpt-6-luna', reasoningEffort: 'low' };
  const info = { ...settings, folders: [], createdAt: 1, updatedAt: 1 };
  const conversation = (id, title) => ({ ...info, id, title, turns: [{ id: `${id}-1`, status: 'completed', items: [
    { id: `${id}-u1`, kind: 'user', text: '지난 요청을 정리해 주세요.' }, { id: `${id}-a1`, kind: 'assistant', text: `${title}: 지난 답변입니다.` }] }] });
  const store = new Map([['report', conversation('report', '주간 보고 정리')], ['table', conversation('table', '표 검토')], ['notes', conversation('notes', '회의 메모')]]);
  const outlineTurns = Array.from({ length: 16 }, (_, i) => ({
    id: `review-${i}`, status: 'completed', items: [
      { id: `request-${i}`, kind: 'user', text: `${i + 1}주차 검토 결과를 정리해 주세요.\n남은 일도 알려 주세요.` },
      { id: `reply-${i}`, kind: 'assistant', text: `검토 의견 ${i + 5}건 중 **${i + 3}건**을 반영했습니다.\n\n단위 표기와 표 제목을 통일했습니다. 남은 두 건은 다음 회의에서 논의할 예정입니다.` },
    ],
  }));
  store.set('review', { ...info, id: 'review', title: '검토 기록', turns: outlineTurns });
  const activity = value => {
    const turn = value.turns.findLast(turn => !turn.items.length || turn.items.some(item => item.kind !== 'compaction'));
    if (value.userInput) return { status: 'waitingForUser', summary: value.userInput.questions[0].question, userInput: value.userInput };
    return turn.status === 'inProgress' ? { status: 'inProgress', summary: '' } : { status: turn.status, turnId: turn.id, summary: '' };
  };
  const finish = id => {
    const value = store.get(id), turn = value.turns.at(-1);
    turn.status = 'completed';
    turn.items.push({ id: `${turn.id}-answer`, kind: 'assistant', text: `${value.title}: 새 답변을 마쳤습니다.` });
  };
  const skills = [
    ['litzio-guide', '리치오의 문서 편집과 비서 기능 사용법을 안내합니다.'],
    ['weekly-report', '회의 메모를 읽고 이번 주의 결과와 남은 일을 정리합니다.', '주간 보고서'],
    ['table-check', '표의 단위와 수치를 확인합니다.', '표 검토'],
    ['meeting-notes', '회의록에서 결정 사항과 할 일을 찾습니다.', '회의록'],
    ['file-review', '문서의 표현과 맞춤법을 검토합니다.', '문서 검토'],
  ].map(([name, description, displayName]) => ({ name, description, displayName, path: name + '/SKILL.md' }));
  await page.route('**/api/assistant/skills*', route => route.fulfill({ json: { skills, errors: [] } }));
  const sends = [], actions = [];
  let heldSnapshot, listRead = 0;
  await page.route('**/api/assistant/settings*', route => route.fulfill({ json: settings }));
  await page.route('**/api/assistant/models*', route => route.fulfill({ json: { provider: 'codex', models: [{ id: 'luna', model: settings.model, displayName: 'GPT Luna', defaultReasoningEffort: 'low', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] }] } }));
  await page.route('**/api/assistant/diagnostics*', route => route.fulfill({ json: { provider: 'codex', connected: true, account: { type: 'chatgpt' } } }));
  await page.route('**/api/assistant/conversations*', async route => {
    const request = route.request();
    if (request.method() === 'POST') {
      const body = request.postDataJSON();
      actions.push(body.action);
      const value = store.get(body.id);
      if (body.action === 'compact') value.turns.push({ id: 'compact-' + actions.length, status: 'inProgress',
        items: [{ id: 'marker', kind: 'compaction', status: 'inProgress', text: '' }] });
      if (body.action === 'send') {
        sends.push(body);
        value.turns.push({ id: `${body.id}-${value.turns.length + 1}`, status: 'inProgress', items: [{ id: body.submissionId, kind: 'user', submissionId: body.submissionId, text: body.message }] });
        return route.fulfill({ json: { submission: { id: body.submissionId, status: 'accepted', conversationId: body.id }, conversation: value } });
      }
      if (body.action === 'answer') {
        value.userInput.status = 'answered'; value.userInput.answers = body.answers;
        delete value.userInput;
        value.turns.at(-1).status = 'completed';
      }
      return route.fulfill({ json: value });
    }
    // The scenario runs without URL; query values here are plain IDs.
    const query = name => new RegExp(`[?&]${name}=([^&]*)`).exec(request.url())?.[1];
    const id = query('id'), submissionId = query('submissionId');
    if (id && id === heldSnapshot?.id) await heldSnapshot.released;
    if (!id && !submissionId) listRead = Date.now();
    if (submissionId) return route.fulfill({ json: { submission: { id: submissionId, status: 'accepted' } } });
    return route.fulfill({ json: id ? store.get(id) : [...store.values()].map(({ id, title, provider, folders, createdAt, updatedAt, ...value }) =>
      ({ id, title, provider, folders, createdAt, updatedAt, activity: activity(value) })) });
  });

  await page.setViewportSize({ width: 1920, height: 1080 });
  await openPath(page, assistantFixture.document);
  await page.evaluate(prefix => {
    localStorage.setItem(prefix + '.uiLanguage', 'ko');
    localStorage.removeItem(prefix + '.assistantConversation.v2');
    localStorage.setItem(prefix + '.assistantConversationSeen.v1', JSON.stringify({ report: 'report-1', table: 'table-1', notes: 'notes-1', review: 'review-15' }));
  }, brand.storagePrefix);
  await page.reload();
  const panel = page.getByTestId('assistant-panel');
  // The conversations' status: the Activity bar Assistant item, or the title-strip button while a tab is full screen.
  const status = page.getByTestId('activity-bar').locator('[data-activity-id="assistant"] .assistant-status');
  const titleButton = page.locator('.title-actions .assistant-trigger');
  const roster = page.getByTestId('assistant-roster');
  const row = title => roster.locator('.assistant-history-row').filter({ hasText: title });
  const rowMenu = async (title, item) => {
    await row(title).getByRole('button', { name: `${title} 더 보기`, exact: true }).click();
    await page.getByRole('menuitem', { name: item, exact: true }).click();
  };
  const tab = (title, group) => (group === undefined ? page : page.locator(`[data-editor-group="${group}"]`)).getByRole('tab', { name: new RegExp(`^${title}`) });
  const view = id => page.locator(`[data-document-tab="conversation:${id}"]`);
  const message = id => view(id).getByRole('textbox', { name: '비서에게 메시지', exact: true });
  const send = async (id, text) => {
    await expect(message(id)).toBeEnabled();
    await message(id).fill(text);
    await message(id).press('Enter');
    await expect.poll(() => sends.at(-1)?.message).toBe(text);
  };
  await page.getByTestId('activity-bar').locator('[data-activity-id="assistant"]').click();
  await expect(row('주간 보고 정리')).toBeVisible();

  // #2536: the same transcript in the panel and a wide tab. Only the tab has room in its left margin.
  const outline = surface => surface.getByRole('toolbar', { name: '내 메시지 목록' });
  await row('검토 기록').getByRole('button', { name: /^검토 기록(,|$)/ }).click();
  await expect(panel).toContainText('16주차');
  await expect(outline(panel)).toHaveCount(0);
  const shotSlash = name => page.screenshot({ path: 'docs/design/assets/assistant-skills-1047/' + name + '.png', animations: 'disabled' });
  const box = panel.getByRole('textbox', { name: '비서에게 메시지' });
  if (screenshots) await page.setViewportSize({ width: 1440, height: 900 });
  const initial = await box.boundingBox();
  await box.fill('/');
  const options = panel.getByRole('listbox').getByRole('option');
  await expect(options).toHaveCount(6);
  await expect(options.first()).toContainText('/compact');
  expect(await box.boundingBox()).toEqual(initial);
  if (screenshots) {
    for (const theme of ['light', 'dark']) {
      await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, theme);
      await shotSlash('panel-' + theme);
    }
    await page.locator('html').evaluate(html => { delete html.dataset.theme; });
  }
  await page.setViewportSize({ width: 1440, height: 360 });
  const popup = panel.locator('.assistant-slash');
  await expect.poll(async () => (await popup.boundingBox()).y).toBeGreaterThanOrEqual(0);
  await expect(panel.locator('.assistant-slash-description')).toBeInViewport();
  await page.setViewportSize({ width: 1440, height: 900 });
  skills[0].description += ' (report)';
  await box.fill('');
  await box.fill('/report');
  await expect(options).toHaveCount(2);
  await expect(options.first()).toContainText('/weekly-report');
  skills[0].description = skills[0].description.replace(' (report)', '');
  await box.fill('/보고');
  await expect(options.first()).toContainText('/weekly-report');
  await box.fill('초안 /정리');
  await expect(options.first()).toContainText('/compact');
  await box.fill('초안 /wjdfl');
  await expect(options.first()).toContainText('/compact');
  outlineTurns.at(-1).status = 'inProgress';
  await expect(options.first()).toContainText('답변이 끝난 뒤 정리할 수 있습니다');
  if (screenshots) await shotSlash('busy');
  await box.press('Enter');
  await expect(box).toHaveValue('초안 /wjdfl');
  expect(actions).not.toContain('compact');
  outlineTurns.at(-1).status = 'completed';
  await expect(options.first()).toContainText('대화 정리');
  await box.press('Enter');
  await expect(box).toHaveValue('초안 ');
  await expect(panel.getByText('대화를 정리하는 중…')).toBeVisible();
  await expect(panel.getByRole('button', { name: '응답 중단', exact: true })).toBeEnabled();
  await box.press('Enter');
  expect(sends).toHaveLength(0);
  const reviewMark = row('검토 기록').locator('.assistant-history-mark');
  await expect(reviewMark).not.toHaveAttribute('data-state', 'working');
  if (screenshots) await shotSlash('running');
  const marker = outlineTurns.at(-1);
  marker.items[0].status = marker.status = 'completed';
  await expect(panel.getByText('이전 대화를 정리함')).toHaveCount(1);
  await expect(reviewMark).not.toHaveAttribute('data-state', 'working');
  if (screenshots) await shotSlash('completed');
  await box.fill('/compact');
  await box.press('Escape');
  await box.press('Enter');
  await expect(panel.getByText('대화를 정리하는 중…')).toBeVisible();
  const failed = outlineTurns.at(-1);
  failed.status = 'failed';
  failed.error = '시험용 실패';
  await expect(panel.getByRole('alert')).toContainText('시험용 실패');
  await panel.getByRole('button', { name: '다시 시도', exact: true }).click();
  await expect(panel.getByText('대화를 정리하는 중…')).toBeVisible();
  outlineTurns.splice(-3);
  await expect(panel.locator('.assistant-compaction')).toHaveCount(0);
  await box.fill('');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await panel.getByRole('button', { name: '비서 닫기', exact: true }).click();
  // Closing returns focus to the row on the next frame; a menu opened before that would close again.
  await expect(row('검토 기록').getByRole('button', { name: /^검토 기록(,|$)/ })).toBeFocused();
  await rowMenu('검토 기록', '탭으로 열기');
  const review = view('review'), rail = outline(review);
  const tick = week => rail.getByRole('button', { name: `${week}주차 검토 결과를 정리해 주세요.`, exact: true });
  const transcript = review.locator('.assistant-transcript');
  const atTop = async week => {
    await expect(tick(week)).toHaveAttribute('aria-current', 'location');
    await expect.poll(async () => {
      const bubble = review.getByRole('group', { name: '내 메시지', exact: true }).filter({ hasText: new RegExp(`^${week}주차`) });
      return Math.abs((await bubble.boundingBox()).y - (await transcript.boundingBox()).y);
    }).toBeLessThan(2);
  };
  await expect(rail.getByRole('button')).toHaveCount(outlineTurns.length);
  if (screenshots) {
    await message('review').fill('/');
    await expect(review.getByRole('option')).toHaveCount(6);
    await shotSlash('tab-wide');
    await page.setViewportSize({ width: 1440, height: 900 });
    await shotSlash('tab');
    await message('review').fill('');
    await page.setViewportSize({ width: 1920, height: 1080 });
  }
  // #3028: no seam between the transcript and the tab around it.
  expect(await review.locator('.assistant-reading').evaluate(el => getComputedStyle(el).backgroundColor))
    .toBe(await page.evaluate(() => { const probe = document.body.appendChild(document.createElement('i')); probe.style.color = 'var(--id-color-canvas)'; const color = getComputedStyle(probe).color; probe.remove(); return color; }));
  await expect(rail.locator('[tabindex="0"]')).toHaveCount(1);
  if (screenshots) {
    for (const [width, height, theme] of [[1440, 900, 'light'], [1440, 900, 'dark'], [1920, 1080, 'light'], [640, 900, 'dark']]) {
      await page.setViewportSize({ width, height });
      await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, theme);
      await page.mouse.move(width / 2, height - 1);
      if (width === 640) await expect(rail).toHaveCount(0);
      else {
        await expect(rail).toBeVisible();
        if (theme === 'dark') {
          await tick(12).hover();
          await expect(page.locator('[data-slot=tooltip-content][data-open]')).toHaveText('12주차 검토 결과를 정리해 주세요.');
        }
      }
      await page.screenshot({ path: `tmp/outline-after-${width}-${theme}.png`, animations: 'disabled' });
    }
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.locator('html').evaluate(html => { delete html.dataset.theme; });
  }
  await tick(6).click();
  await atTop(6);
  await page.keyboard.press('ArrowDown');
  await expect(tick(7)).toBeFocused();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toHaveText('7주차 검토 결과를 정리해 주세요.');
  await page.keyboard.press('Enter');
  await atTop(7);
  await expect(tick(7)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(tick(6)).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Space');
  await atTop(16);
  await tick(7).click();
  await atTop(7);
  outlineTurns.push({ id: 'extra', status: 'completed', items: [{ id: 'extra-answer', kind: 'assistant', text: '추가 검토도 마쳤습니다.' }] });
  const bottom = review.getByRole('button', { name: '새 내용 · 맨 아래로' });
  await expect(bottom).toBeVisible();
  await atTop(7);
  await transcript.hover();
  await page.mouse.wheel(0, -100);
  await expect(tick(6)).toHaveAttribute('aria-current', 'location');
  await bottom.click();
  await expect(review.getByText('추가 검토도 마쳤습니다.')).toBeInViewport();
  await expect(bottom).toBeHidden();
  await page.getByRole('button', { name: '검토 기록 닫기', exact: true }).click();
  store.delete('review');

  // The row menu opens the conversation as a tab of the focused group; the panel stays closed.
  await rowMenu('주간 보고 정리', '탭으로 열기');
  await expect(tab('주간 보고 정리')).toHaveAttribute('aria-selected', 'true');
  await expect(view('report')).toContainText('주간 보고 정리: 지난 답변입니다.');
  await expect(outline(view('report'))).toHaveCount(0);
  await expect(message('report')).toBeFocused();
  await expect(panel).toBeHidden();

  // Sending from the tab carries the document this window showed last, and the reply shows in the tab.
  await send('report', '이번 주 진행 상황을 정리해 주세요.');
  expect(sends.at(-1)).toMatchObject({ id: 'report', document: { path: assistantFixture.document } });
  await expect(view('report')).toContainText('생각 중…');
  await expect(tab('주간 보고 정리')).toHaveAccessibleName('주간 보고 정리, 작업 중…');
  finish('report');
  await expect(view('report')).toContainText('주간 보고 정리: 새 답변을 마쳤습니다.');
  // A visible transcript at its end reads the finished turn, so the tab and row become quiet again.
  await expect(tab('주간 보고 정리')).toHaveAccessibleName('주간 보고 정리');
  await expect.poll(() => page.evaluate(prefix => JSON.parse(localStorage.getItem(prefix + '.assistantConversationSeen.v1')).report, brand.storagePrefix)).toBe('report-2');

  const open = title => row(title).getByRole('button', { name: new RegExp(`^${title}(,|$)`) });
  const seen = () => page.evaluate(prefix => JSON.parse(localStorage.getItem(prefix + '.assistantConversationSeen.v1')), brand.storagePrefix);
  const document = page.locator('[data-editor-group="0"]').getByRole('tab', { name: /^document\.md/ });

  // Beside: the conversation moves to the other group and the document shows again next to it.
  await rowMenu('주간 보고 정리', '옆에 열기');
  await expect(tab('주간 보고 정리', 1)).toHaveAttribute('aria-selected', 'true');
  await expect(document).toHaveAttribute('aria-selected', 'true');
  await expect(view('report')).toBeVisible();
  await expect(page.locator('[data-document-tab]:not([hidden]) .ProseMirror')).toBeVisible();
  // The tab's context line names the file its messages carry, the document the window showed last, and follows it.
  const context = view('report').locator('.assistant-context');
  const carried = async () => (await context.getAttribute('title')).split('\n')[0];
  await expect.poll(carried).toBe(assistantFixture.document);
  await page.locator('[data-editor-group="0"]').getByRole('tab', { name: /^technical-document\.md/ }).click();
  await expect.poll(carried).toMatch(/[\\/]technical-document\.md$/);
  await expect(context).toContainText('technical-document.md');
  await send('report', '이 문서의 목차를 알려 주세요.');
  expect(sends.at(-1).document.path).toBe(await carried());
  finish('report');
  await expect.poll(async () => (await seen()).report).toBe('report-3');

  // #2787: a tab or an Explorer file dropped on a conversation attaches its file there; neither one moves.
  const explorerItem = page.getByTestId('activity-bar').locator('[data-activity-id="explorer"]'), assistantItem = page.getByTestId('activity-bar').locator('[data-activity-id="assistant"]');
  const chips = surface => surface.locator('.assistant-composer .assistant-reference');
  const composer = view('report').locator('.assistant-composer');
  const technicalTab = page.locator('[data-editor-group="0"]').getByRole('tab', { name: /^technical-document\.md/ });
  const explorerFile = page.getByTestId('sidebar').locator(`[role="treeitem"][data-path=${JSON.stringify(assistantFixture.document)}]`);
  const indicator = page.locator('.editor-tab-drop-indicator');
  const dragTo = async (source, area, { refused = false, capture } = {}) => {
    const from = await source.boundingBox();
    await page.mouse.move(from.x + 20, from.y + from.height / 2);
    await page.mouse.down();
    try {
      await page.mouse.move(from.x + 20, from.y + from.height / 2 + 12, { steps: 4 });
      // Pressing a tab activates it, which can change the layout.
      const to = await area.boundingBox();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
      await page.mouse.move(to.x + to.width / 2 + 1, to.y + to.height / 2);
      if (refused) await expect(indicator).toHaveCount(0);
      else await expect.poll(async () => JSON.stringify(await indicator.boundingBox()) === JSON.stringify(await area.boundingBox())).toBe(true);
      if (capture) await page.screenshot({ path: capture, animations: 'disabled' });
    } finally { await page.mouse.up(); }
    await expect(indicator).toHaveCount(0);
  };
  const tabOrder = () => page.getByRole('tab').evaluateAll(tabs => tabs.map(tab => tab.id));
  const placed = await tabOrder();
  await explorerItem.click();
  await expect(explorerFile).toBeVisible();
  await message('report').fill('쓰던 글');
  await dragTo(explorerFile, composer);
  await expect(chips(view('report'))).toHaveText(['document.md']);
  await expect(message('report')).toBeFocused();
  await dragTo(technicalTab, composer);
  await dragTo(document, composer);
  await expect(chips(view('report'))).toHaveText(['document.md', 'technical-document.md']);
  await page.keyboard.type(' 이어서');
  await expect(message('report')).toHaveValue('쓰던 글 이어서');
  // A conversation has no file: its tab is refused there instead of being moved.
  await dragTo(tab('주간 보고 정리', 1), composer, { refused: true });
  expect(await tabOrder()).toEqual(placed);
  // #2788: files from another program follow the same places; over the transcript they are refused, not opened by the browser.
  const cdp = await page.context().newCDPSession(page), address = page.url();
  const dropFile = async area => {
    const to = await area.boundingBox();
    for (const type of ['dragEnter', 'dragOver', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x: to.x + to.width / 2, y: to.y + to.height / 2,
      data: { items: [], files: [assistantFixture.document], dragOperationsMask: 1 } });
    await expect(indicator).toHaveCount(0);
  };
  const refusal = page.getByRole('alert').filter({ hasText: 'document.md: 브라우저에서는 파일의 위치를 알 수 없습니다.' });
  await dropFile(view('report').locator('.assistant-transcript'));
  await expect(refusal).toHaveCount(0);
  await dropFile(composer);
  await expect(refusal).toBeVisible();
  await expect(message('report')).toBeFocused();
  expect(page.url()).toBe(address);
  await message('report').press('Enter');
  await expect.poll(() => sends.at(-1).message).toBe('쓰던 글 이어서');
  expect(sends.at(-1).references).toEqual([assistantFixture.document, sends.at(-1).document.path]);
  await expect(chips(view('report'))).toHaveCount(0);
  finish('report');
  await expect.poll(async () => (await seen()).report).toBe('report-4');
  // The panel takes them anywhere. The tab menu attaches to the conversation that had the focus last.
  await titleButton.click();
  await expect(panel.getByRole('textbox', { name: '비서에게 메시지', exact: true })).toBeEnabled();
  await dragTo(tab('주간 보고 정리', 1), panel, { refused: true });
  await dragTo(technicalTab, panel);
  await dragTo(explorerFile, panel);
  await expect(chips(panel)).toHaveText(['technical-document.md', 'document.md']);
  await expect(panel.getByRole('textbox', { name: '비서에게 메시지', exact: true })).toBeFocused();
  const addToChat = page.getByRole('menuitem', { name: '채팅에 추가', exact: true });
  await chips(panel).first().getByRole('button').click();
  await technicalTab.click({ button: 'right' });
  await addToChat.click();
  await expect(chips(panel)).toHaveText(['document.md', 'technical-document.md']);
  await tab('주간 보고 정리', 1).click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: '닫기', exact: true })).toBeVisible();
  await expect(addToChat).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(await tabOrder()).toEqual(placed);
  for (const chip of [1, 0]) await chips(panel).nth(chip).getByRole('button').click();
  await panel.getByRole('button', { name: '비서 닫기', exact: true }).click();
  await assistantItem.click();
  await expect(roster).toBeVisible();

  // Choosing a conversation that has a tab goes to that tab; the panel does not show it as well.
  await document.click();
  await open('주간 보고 정리').click();
  await expect(message('report')).toBeFocused();
  await expect(panel).toBeHidden();
  await expect(open('주간 보고 정리')).toHaveAttribute('aria-current', 'page');

  // Another conversation opens in the panel as before; the panel's menu hands it to a tab beside and starts a new one.
  await open('표 검토').click();
  await expect(panel).toContainText('표 검토: 지난 답변입니다.');
  await panel.getByRole('button', { name: '더 많은 작업', exact: true }).click();
  await page.getByRole('menuitem', { name: '옆에 열기', exact: true }).click();
  await expect(tab('표 검토', 0)).toHaveAttribute('aria-selected', 'true');
  await expect(view('table')).toContainText('표 검토: 지난 답변입니다.');
  await expect(panel.getByText('어떤 작업을 맡길까요?')).toBeVisible();
  await expect(panel).not.toContainText('표 검토: 지난 답변입니다.');
  await expect(view('report')).toBeVisible();

  // Two conversations side by side: both are visible, so neither counts on the Activity bar item; each reads its own end.
  await send('table', '표 머리글을 맞춰 주세요.');
  await expect(view('table')).toContainText('생각 중…');
  await send('report', '요약을 세 줄로 줄여 주세요.');
  await expect(view('report')).toContainText('생각 중…');
  await expect(status).toHaveCount(0);
  finish('table'); finish('report');
  await expect(view('table')).toContainText('표 검토: 새 답변을 마쳤습니다.');
  await expect(view('report')).toContainText('주간 보고 정리: 새 답변을 마쳤습니다.');
  await expect.poll(async () => { const marks = await seen(); return [marks.table, marks.report]; }).toEqual(['table-2', 'report-5']);
  await expect(status).toHaveCount(0);
  // A tab behind another tab of its group is not shown: its unread finish counts again.
  await send('table', '열 순서도 바꿔 주세요.');
  await document.click();
  await expect(view('table')).toBeHidden();
  await expect(status).toHaveAttribute('data-status', 'working');
  finish('table');
  await expect(status).toHaveAttribute('data-status', 'completed');
  await expect(titleButton).not.toHaveAttribute('data-status');
  await expect(tab('표 검토', 0)).toHaveAccessibleName('표 검토, 완료 (읽지 않음)');
  // A conversation tab in full screen hides the Activity bar: the title-strip button carries the other conversation's status.
  await tab('주간 보고 정리', 1).click();
  await page.getByRole('button', { name: '전체화면', exact: true }).click();
  await expect(page.getByTestId('activity-bar')).toBeHidden();
  await expect(view('report')).toBeVisible();
  await expect(titleButton).toHaveAttribute('data-status', 'completed');
  await page.getByRole('button', { name: '전체화면 끝내기', exact: true }).click();
  await expect(titleButton).not.toHaveAttribute('data-status');
  await tab('표 검토', 0).click();
  await expect(status).toHaveCount(0);

  // Closing a working conversation's tab only closes the view: the Host is not asked to stop, the roster keeps its state.
  await send('report', '마지막으로 제목을 붙여 주세요.');
  await expect(view('report')).toContainText('생각 중…');
  await message('report').fill('닫기 전에 쓰던 글');
  // Pressed from the document, the close button beside it stays under the pointer: the docked Outline waits for release.
  await panel.getByRole('button', { name: '비서 닫기', exact: true }).click();
  await document.click();
  await expect(page.getByTestId('document-panel')).toBeVisible();
  await page.getByRole('button', { name: '주간 보고 정리 닫기', exact: true }).click();
  await expect(tab('주간 보고 정리')).toHaveCount(0);
  await expect(row('주간 보고 정리').locator('.assistant-history-mark')).toHaveAttribute('data-state', 'working');
  await expect(status).toHaveAttribute('data-status', 'working');
  expect(actions).not.toContain('interrupt');
  finish('report');
  await expect(row('주간 보고 정리').locator('.assistant-history-mark')).toHaveAttribute('data-state', 'unread');

  // Reopen closed tab brings the conversation back as a tab, with the turn that finished meanwhile.
  const commands = page.getByRole('dialog', { name: '커맨드 센터', exact: true });
  const reopenClosed = async () => {
    await page.keyboard.press('Control+Slash');
    await commands.getByRole('combobox').fill('> 닫은 탭 다시 열기');
    await commands.getByRole('option', { name: '닫은 탭 다시 열기', exact: true }).click();
    await expect(commands).toBeHidden();
  };
  await reopenClosed();
  await expect(tab('주간 보고 정리')).toHaveAttribute('aria-selected', 'true');
  await expect(view('report')).toContainText('주간 보고 정리: 새 답변을 마쳤습니다.');
  // The text typed before closing comes back with the tab; attached files and images do not.
  await expect(message('report')).toHaveValue('닫기 전에 쓰던 글');
  await message('report').fill('');
  await expect(row('주간 보고 정리').locator('.assistant-history-mark')).not.toHaveAttribute('data-state', /./);
  const closeReport = () => page.getByRole('button', { name: '주간 보고 정리 닫기', exact: true }).click();
  // Opened again before Reopen closed tab, the conversation's tab takes the kept text into its empty composer.
  await message('report').fill('다시 연 탭으로 갈 글');
  await closeReport();
  await rowMenu('주간 보고 정리', '탭으로 열기');
  await expect(message('report')).toHaveValue('');
  await reopenClosed();
  await expect(message('report')).toHaveValue('다시 연 탭으로 갈 글');
  // Text typed there meanwhile is not replaced; the kept record moves below the next one, which opens next.
  const technical = page.locator('[data-editor-group="0"]').getByRole('tab', { name: /^technical-document\.md/ });
  await page.getByRole('button', { name: 'technical-document.md 닫기', exact: true }).click();
  await expect(technical).toHaveCount(0);
  await closeReport();
  await rowMenu('주간 보고 정리', '탭으로 열기');
  await message('report').fill('새로 쓰는 글');
  await reopenClosed();
  await expect(message('report')).toBeFocused();
  await expect(message('report')).toHaveValue('새로 쓰는 글');
  await reopenClosed();
  await expect(technical).toHaveAttribute('aria-selected', 'true');
  // Once its composer is empty, the kept record restores there.
  await tab('주간 보고 정리').click();
  await message('report').fill('');
  await reopenClosed();
  await expect(message('report')).toHaveValue('다시 연 탭으로 갈 글');
  // Shown in the panel, the conversation moves to the reopened tab with the kept text; the panel starts a new one.
  await closeReport();
  await open('주간 보고 정리').click();
  await expect(panel).toContainText('주간 보고 정리: 새 답변을 마쳤습니다.');
  await reopenClosed();
  await expect(message('report')).toHaveValue('다시 연 탭으로 갈 글');
  await expect(panel.getByText('어떤 작업을 맡길까요?')).toBeVisible();
  await message('report').fill('');
  await panel.getByRole('button', { name: '비서 닫기', exact: true }).click();

  // A roster answer reaches the tab that shows the conversation at once, without waiting for its next read.
  const question = { requestId: 'choice', turnId: 'notes-2', delivery: 'blocking', status: 'pending', questions: [{ id: 'format', header: '', isOther: false, isSecret: false,
    question: '회의 메모를 어떤 형식으로 정리할까요?', options: [{ label: '표', description: '' }, { label: '목록', description: '' }] }] };
  const notes = store.get('notes');
  notes.userInput = question;
  notes.turns.push({ id: question.turnId, status: 'inProgress', items: [{ id: 'notes-question', kind: 'question', text: '', question }] });
  await rowMenu('회의 메모', '탭으로 열기');
  await expect(view('notes').getByTestId('assistant-question')).toHaveAttribute('data-question-status', 'pending');
  let release; heldSnapshot = { id: 'notes', released: new Promise(resolve => { release = resolve; }) };
  await row('회의 메모').getByRole('button', { name: '표 (회의 메모에 답하기)', exact: true }).click();
  await expect(view('notes').getByTestId('assistant-question')).toHaveAttribute('data-question-status', 'answered');
  expect(actions.filter(action => action === 'answer')).toHaveLength(1);
  release(); heldSnapshot = undefined;

  // A tab shows a turn that finished elsewhere while the panel and roster are closed, so nothing keeps the list
  // reading: the transcript at its end still reads it, and the tab's mark clears.
  await page.getByTestId('activity-bar').locator('[data-activity-id="explorer"]').click();
  await expect(roster).toBeHidden();
  await document.click();
  await expect(view('table')).toBeHidden();
  // Nothing keeps the list reading now; its last read, at most one poll interval away, ends before the turn appears.
  await expect.poll(() => Date.now() - listRead, { timeout: 5000 }).toBeGreaterThan(2000);
  store.get('table').turns.push({ id: 'table-elsewhere', status: 'completed', items: [
    { id: 'table-elsewhere-u', kind: 'user', text: '다른 창에서 보낸 요청입니다.' }, { id: 'table-elsewhere-a', kind: 'assistant', text: '다른 창에서 마친 답변입니다.' }] });
  await tab('표 검토', 0).click();
  await expect(view('table')).toContainText('다른 창에서 마친 답변입니다.');
  await expect.poll(async () => (await seen()).table).toBe('table-elsewhere');
  await expect(tab('표 검토', 0)).toHaveAccessibleName('표 검토');
  await page.getByTestId('activity-bar').locator('[data-activity-id="assistant"]').click();
  await expect(row('표 검토').locator('.assistant-history-mark')).not.toHaveAttribute('data-state', /./);

  if (screenshots) {
    // Visual review only (#2349): every capture is taken from the state the steps above already checked.
    // The docked panel would leave room for only one group.
    if (await panel.isVisible()) await panel.getByRole('button', { name: '비서 닫기', exact: true }).click();
    for (const title of ['주간 보고 정리', '표 검토', '회의 메모']) {
      const close = page.getByRole('button', { name: `${title} 닫기`, exact: true });
      if (await close.count()) await close.click();
    }
    const long = (id, request, answer) => store.get(id).turns.push({ id: `${id}-capture`, status: 'completed', items: [
      { id: `${id}-capture-u`, kind: 'user', text: request }, { id: `${id}-capture-a`, kind: 'assistant', text: answer }] });
    long('report', '이번 주 보고를 팀장님께 보낼 수 있게 다듬어 주세요.', '이번 주 보고를 세 부분으로 정리했습니다.\n\n1. **진행한 일**: 요구사항 문서의 표 형식을 통일하고, 검토 의견 12건 중 9건을 반영했습니다.\n2. **남은 일**: 성능 측정 결과를 표로 옮기고, 남은 의견 3건은 다음 주 회의에서 결정합니다.\n3. **도움이 필요한 일**: 시험 장비 일정이 겹쳐 수요일 측정이 늦어질 수 있습니다.\n\n문서의 머리말과 맺음말은 그대로 두었습니다. 더 줄이거나 표로 바꾸고 싶으면 말씀해 주세요.');
    long('table', '표의 단위 표기를 확인해 주세요.', '표 3개를 확인했습니다. 단위가 열 제목에 있는 표가 2개, 칸마다 적힌 표가 1개입니다. 칸마다 적힌 표도 열 제목으로 옮기면 세 표가 같은 모양이 됩니다.');
    const capture = async (name, { sizes = [[1920, 1080], [1440, 900]], themes = ['light', 'dark'], prepare, target } = {}) => {
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        for (const theme of themes) {
          await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, theme);
          await page.mouse.move(width / 2, height - 1);
          if (prepare) await prepare();
          await (target ?? page).screenshot({ path: `docs/design/assets/assistant-tabs-2349/${name}-${width}-${theme}.png`, animations: 'disabled' });
          if (prepare) { await page.keyboard.press('Escape'); await expect(page.getByRole('menu')).toHaveCount(0); }
        }
      }
    };
    // #2787: the tab menu, both drop places and the attached files.
    const look = async (width, height, theme) => {
      await page.setViewportSize({ width, height });
      await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, theme);
    };
    const shot = name => `docs/design/assets/add-to-chat-2787/${name}.png`;
    await look(1440, 900, 'light');
    await explorerItem.click();
    await document.click();
    await document.click({ button: 'right' });
    await expect(addToChat).toBeVisible();
    await addToChat.hover();
    await page.screenshot({ path: shot('menu-1440-ko-light'), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await look(1440, 900, 'dark');
    await titleButton.click();
    await expect(panel.getByRole('textbox', { name: '비서에게 메시지', exact: true })).toBeEnabled();
    await dragTo(document, panel, { capture: shot('drag-panel-1440-ko-dark') });
    await dragTo(technicalTab, panel);
    await panel.getByRole('textbox', { name: '비서에게 메시지', exact: true }).fill('두 문서에서 서로 다른 내용을 알려 주세요.');
    await look(640, 900, 'dark');
    await page.screenshot({ path: shot('chips-640-ko-dark'), animations: 'disabled' });
    await look(1920, 1080, 'light');
    await panel.getByRole('textbox', { name: '비서에게 메시지', exact: true }).fill('');
    for (const chip of [1, 0]) await chips(panel).nth(chip).getByRole('button').click();
    await panel.getByRole('button', { name: '비서 닫기', exact: true }).click();
    await assistantItem.click();
    await document.click();
    await rowMenu('주간 보고 정리', '옆에 열기');
    await expect(view('report')).toContainText('도움이 필요한 일');
    await explorerItem.click();
    await dragTo(explorerFile, composer, { capture: shot('drag-composer-1920-ko-light') });
    await chips(view('report')).getByRole('button').click();
    await assistantItem.click();
    // The list learns the added turn on its next read; until then the read conversation would still show a mark.
    await expect(tab('주간 보고 정리', 1)).toHaveAccessibleName('주간 보고 정리');
    await expect(row('주간 보고 정리').locator('.assistant-history-mark')).not.toHaveAttribute('data-state', /./);
    await expect(row('표 검토').locator('.assistant-history-mark')).toHaveAttribute('data-state', 'unread');
    await capture('document-beside');
    await document.click();
    await rowMenu('표 검토', '탭으로 열기');
    await expect(view('table')).toContainText('세 표가 같은 모양이 됩니다.');
    await capture('two-conversations');
    await page.getByRole('button', { name: '표 검토 닫기', exact: true }).click();
    await page.getByRole('button', { name: '주간 보고 정리 닫기', exact: true }).click();
    await expect(page.locator('[data-editor-group="1"]')).toHaveCount(0);
    await rowMenu('주간 보고 정리', '탭으로 열기');
    await expect(view('report')).toContainText('도움이 필요한 일');
    await capture('wide-tab');
    await capture('row-menu', { prepare: () => row('표 검토').getByRole('button', { name: '표 검토 더 보기', exact: true }).click() });
    await open('표 검토').click();
    await expect(panel).toContainText('세 표가 같은 모양이 됩니다.');
    await capture('panel-menu', { prepare: () => panel.getByRole('button', { name: '더 많은 작업', exact: true }).click() });
    await panel.getByRole('button', { name: '비서 닫기', exact: true }).click();
    // Tab marks: one conversation waits on a question, another is working.
    await rowMenu('표 검토', '탭으로 열기');
    await send('table', '단위를 열 제목으로 옮겨 주세요.');
    const waiting = { ...question, requestId: 'capture', turnId: 'notes-capture', status: 'pending' };
    notes.userInput = waiting;
    notes.turns.push({ id: waiting.turnId, status: 'inProgress', items: [{ id: 'notes-capture-question', kind: 'question', text: '', question: waiting }] });
    await rowMenu('회의 메모', '탭으로 열기');
    await expect(tab('회의 메모')).toHaveAccessibleName('회의 메모, 확인·답변 필요');
    await expect(tab('표 검토')).toHaveAccessibleName('표 검토, 작업 중…');
    await capture('tab-status', { target: page.locator('[data-editor-group="0"] .document-tab-row') });
    await tab('주간 보고 정리').click();
    await capture('narrow', { sizes: [[640, 900]], themes: ['dark'] });
    finish('table');
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.locator('html').evaluate(html => { delete html.dataset.theme; });
  }

  // After a reload the panel remembers its last conversation. Opened as a tab before the panel opens, that conversation
  // stays in the tab: the panel opens on a new conversation instead of resuming it a second time.
  for (const title of ['주간 보고 정리', '표 검토', '회의 메모']) {
    const close = page.getByRole('button', { name: `${title} 닫기`, exact: true });
    if (await close.count()) await close.click();
  }
  await open('주간 보고 정리').click();
  await expect(panel).toContainText('주간 보고 정리: 지난 답변입니다.');
  await panel.getByRole('button', { name: '비서 닫기', exact: true }).click();
  await expect(panel).toBeHidden();
  await page.reload();
  await page.getByTestId('activity-bar').locator('[data-activity-id="assistant"]').click();
  await expect(row('주간 보고 정리')).toBeVisible();
  await expect(panel).toBeHidden();
  await rowMenu('주간 보고 정리', '탭으로 열기');
  await expect(view('report')).toContainText('주간 보고 정리: 지난 답변입니다.');
  await titleButton.click();
  // The message box opens once the panel has settled what it shows.
  await expect(panel.getByRole('textbox', { name: '비서에게 메시지', exact: true })).toBeEnabled();
  await expect(panel.getByText('어떤 작업을 맡길까요?')).toBeVisible();
  await expect(panel).not.toContainText('주간 보고 정리: 지난 답변입니다.');
  await expect(view('report')).toContainText('주간 보고 정리: 지난 답변입니다.');

  await page.evaluate(prefix => {
    for (const key of ['uiLanguage', 'assistantConversation.v2', 'assistantConversationSeen.v1']) localStorage.removeItem(prefix + '.' + key);
  }, brand.storagePrefix);
}
