async (page, { expect, brand, screenshots }) => {
  const settings = { provider: 'codex', permissionMode: 'read-only', model: 'gpt-6-luna', reasoningEffort: 'low' };
  const question = {
    requestId: 'question', turnId: 'question-turn', delivery: 'blocking', status: 'pending',
    questions: [{
      id: 'document', header: '', isOther: false, isSecret: false,
      question: '이번 검토에서는 요약문과 세부 항목을 함께 비교해야 합니다. 검토할 자료 중에서 어느 문서를 가장 먼저 확인하면 좋을까요?',
      options: [{ label: '요약문', description: '' }, { label: '검토 의견', description: '' }],
    }],
  };
  const info = { ...settings, folders: [], createdAt: 1, updatedAt: 1 };
  const waiting = { ...info, id: 'waiting', title: '분기별 연구 자료와 팀별 검토 의견을 정리할 문서 선택',
    userInput: question, turns: [{ id: question.turnId, status: 'inProgress', items: [{ id: 'question-item', kind: 'question', text: '', question }] }] };
  const failed = { ...info, id: 'failed', title: '표 정리',
    turns: [{ id: 'failed-turn', status: 'failed', error: '자료 불러오기에 실패했습니다.', items: [] }] };
  const entries = new Map([
    [waiting.id, { ...info, id: waiting.id, title: waiting.title, activity: { status: 'waitingForUser', summary: question.questions[0].question } }],
    [failed.id, { ...info, id: failed.id, title: failed.title, activity: { status: 'failed', turnId: failed.turns[0].id, summary: failed.turns[0].error } }],
    ['completed', { ...info, id: 'completed', title: '지난 문서 검토', activity: { status: 'completed', turnId: 'completed-turn', summary: '검토를 마쳤습니다.' } }],
  ]);
  let historyNotice = null;
  const conversations = new Map([[waiting.id, waiting], [failed.id, failed]]);
  await page.route('**/api/assistant/settings*', r => r.fulfill({ json: settings }));
  await page.route('**/api/assistant/models*', r => r.fulfill({ json: {
    provider: 'codex', models: [{ id: 'luna', model: settings.model, displayName: 'GPT Luna', defaultReasoningEffort: 'low', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] }],
  } }));
  await page.route('**/api/assistant/diagnostics*', r => r.fulfill({ json: { connected: true, account: { type: 'chatgpt' } } }));
  await page.route('**/api/assistant/conversations*', r => {
    const request = r.request();
    if (request.method() === 'POST') {
      const body = request.postDataJSON();
      if (body.action === 'answer') {
        expect(body).toMatchObject({ id: waiting.id, requestId: question.requestId, answers: { document: { answers: ['요약문'] } } });
        question.status = 'answered'; question.answers = body.answers;
        delete waiting.userInput;
        entries.get(waiting.id).activity = { status: 'inProgress', summary: '' };
      }
      return r.fulfill({ json: conversations.get(body.id) });
    }
    if (request.url().endsWith('?notice=take')) {
      const notice = historyNotice; historyNotice = null;
      return r.fulfill({ json: notice });
    }
    const id = request.url().split('?id=')[1]?.split('&')[0];
    return r.fulfill({ json: id ? conversations.get(id) : [...entries.values()] });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(prefix => localStorage.setItem(prefix + '.uiLanguage', 'ko'), brand.storagePrefix);
  await page.reload();
  const panel = page.getByTestId('assistant-panel');
  const trigger = page.locator('.assistant-trigger');
  const center = page.locator('.notification-center');
  const bell = center.getByRole('button', { name: '알림', exact: true });
  const openConversation = '대화 열기';
  const cards = center.getByRole('listitem').filter({ has: page.getByRole('button', { name: openConversation, exact: true }) });
  const contexts = cards.locator('.notification-context');
  const titles = [waiting.title, failed.title];
  await expect(panel).toBeHidden();
  await expect(bell).toHaveAccessibleDescription('알림: 오류 2개');
  await expect(contexts).toHaveText(titles);
  await expect(cards.first()).toContainText(question.questions[0].question);
  await expect(cards.last()).toContainText('실패 · 자료 불러오기에 실패했습니다.');
  await expect(center).toHaveAttribute('data-presentation', 'automatic');
  await bell.click();
  await expect(center).toHaveAttribute('data-presentation', 'closed');
  if (screenshots) {
    await page.getByTestId('activity-bar').locator('[data-activity-id="assistant"]').click();
    await expect(page.getByTestId('assistant-roster')).toBeVisible();
  }
  await bell.click();
  await expect(center).toHaveAttribute('data-presentation', 'manual');
  const firstCard = await cards.first().elementHandle();
  for (let refresh = 0; refresh < 2; refresh++) {
    await page.waitForResponse(response => response.url().endsWith('/api/assistant/conversations') && response.request().method() === 'GET');
    await expect(contexts).toHaveText(titles);
    expect(await cards.first().evaluate((card, previous) => card === previous, firstCard)).toBe(true);
  }
  await firstCard.dispose();
  if (screenshots) {
    for (const theme of ['light', 'dark']) {
      await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, theme);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `tmp/assistant-notifications-2340/after-1440-${theme}.png`,
        style: '.activity-bar-status { visibility: hidden !important; }' });
    }
  }
  await cards.first().getByRole('button', { name: openConversation, exact: true }).click();
  const questionCard = panel.locator('[data-question-status="pending"]');
  await expect(questionCard).toContainText(question.questions[0].question);
  await expect(contexts).toHaveText([failed.title]);
  await expect(center).toHaveAttribute('data-presentation', 'manual');
  await questionCard.getByRole('radio', { name: '요약문', exact: true }).check();
  await questionCard.getByRole('button', { name: '답변 제출', exact: true }).click();
  await expect(panel.locator('[data-question-status="answered"]')).toContainText('요약문');
  await trigger.click();
  await expect(panel).toBeHidden();
  await expect(bell).toHaveAccessibleDescription('알림: 오류 1개');
  if (await center.getAttribute('data-presentation') === 'closed') await bell.click();
  await cards.first().getByRole('button', { name: openConversation, exact: true }).click();
  await expect(panel.getByText('자료 불러오기에 실패했습니다.', { exact: true })).toBeVisible();
  await expect(bell).toHaveAccessibleDescription('알림: 없음');
  await trigger.click();
  await expect(panel).toBeHidden();
  await expect(bell).toHaveAccessibleDescription('알림: 없음');

  // A recovered history file is told by the closed panel once: the Host hands it out a single time.
  entries.clear();
  historyNotice = { kind: 'skipped', count: 2 };
  await page.reload();
  const recovered = center.getByTestId('assistant-history-notice');
  await expect(recovered).toContainText('읽을 수 없는 대화 2개를 목록에서 뺐습니다. 원본 기록은 보관합니다.');
  await expect(center).toHaveAttribute('data-presentation', 'automatic');
  if (screenshots) await page.screenshot({ path: 'tmp/assistant-history-notice-1440-light.png' });
  const asked = page.waitForResponse(response => response.url().endsWith('?notice=take'));
  await page.reload();
  await asked;
  await expect(bell).toHaveAccessibleDescription('알림: 없음');
  await expect(recovered).toHaveCount(0);
}
