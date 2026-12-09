async (page, { expect, brand, screenshots }) => {
  const settings = { provider: 'codex', permissionMode: 'read-only', model: 'gpt-6-luna', reasoningEffort: 'low' };
  let conversation, receipt, resumes = 0;
  const approvalAnswers = [];
  const refreshInput = () => { conversation.userInput = conversation.turns.flatMap(t => t.items).map(i => i.question).find(q => q?.status === 'pending'); };
  await page.route('**/api/assistant/settings*', r => r.fulfill({ json: settings }));
  await page.route('**/api/assistant/models*', r => r.fulfill({ json: { provider: 'codex', models: [{ id: 'luna', model: settings.model, displayName: 'GPT Luna', defaultReasoningEffort: 'low', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] }] } }));
  await page.route('**/api/assistant/diagnostics*', r => r.fulfill({ json: { connected: true, account: { type: 'chatgpt' } } }));
  await page.route('**/api/assistant/conversations*', async r => {
    if (r.request().method() === 'POST') {
      const body = r.request().postDataJSON();
      if (body.action === 'send') {
        conversation = { id: 'travel-thread', title: 'Travel planning', folders: [], createdAt: 1, updatedAt: 1, ...settings,
          turns: [{ id: 'travel-turn', status: 'inProgress', items: [{ id: 'user', kind: 'user', submissionId: body.submissionId, userMessageSource: 'provider-history', text: body.message }, { id: 'thinking', kind: 'reasoning', text: 'Reviewing travel preferences.' }] }] };
        receipt = { submission: { id: body.submissionId, status: 'accepted', conversationId: conversation.id, itemId: 'user' }, conversation };
        return r.fulfill({ json: receipt });
      }
      if (body.action === 'answer') {
        if (body.requestId.startsWith('permission-')) approvalAnswers.push(body.answers);
        expect(body.displayClient).toBeUndefined();
        const q = conversation.turns.flatMap(t => t.items).find(i => i.question?.requestId === body.requestId).question;
        q.status = 'answered'; q.answers = body.answers; refreshInput();
        if (q.delivery === 'async') {
          const questionAnswer = { requestId: q.requestId, turnId: q.turnId, answers: body.answers };
          conversation.turns.push({ id: `answer-${q.requestId}`, status: 'completed', items: [{
            id: `user-${q.requestId}`, kind: 'user', userMessageSource: 'host', questionAnswer,
            text: 'Litzio question answers (JSON):\n' + JSON.stringify(questionAnswer),
          }] });
        }
      }
      if (body.action === 'resume') resumes++;
      return r.fulfill({ json: conversation });
    }
    const url = r.request().url();
    return r.fulfill({ json: url.includes('submissionId=') ? receipt : url.includes('?id=') ? conversation : conversation ? [conversation] : [] });
  });
  await page.evaluate(prefix => { localStorage.removeItem(prefix + '.assistantConversation.v2'); localStorage.setItem(prefix + '.uiLanguage', 'en'); }, brand.storagePrefix);
  await page.reload(); await page.setViewportSize({ width: 1440, height: 1000 });
  const trigger = page.locator('.assistant-trigger'), panel = page.getByTestId('assistant-panel');
  const capture = async stage => {
    if (!screenshots) return;
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      await page.screenshot({ path: `tmp/2121/after-${stage}-1440-${theme}.png`, style: ".activity-bar-status { visibility: hidden; }" });
    }
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  };
  await trigger.click();
  const message = panel.getByRole('textbox', { name: 'Message assistant', exact: true });
  await expect(message).toBeEnabled(); await message.fill('여행 계획을 도와주세요.'); await message.press('Enter');
  await expect(panel.locator('.assistant-turn .assistant-user')).toHaveCount(1);
  const transcript = panel.getByLabel('Conversation', { exact: true });
  const distanceFromBottom = () => transcript.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight);
  const addQuestion = (id) => {
    const sourceQuestions = [{ title: '예시 여행 계획에서 어떤 여행 방식을 선호하시나요?', options: ['휴식 중심', '관광 중심', '음식 탐방'] }];
    const question = { requestId: id, turnId: 'travel-turn', delivery: 'async', status: 'pending', sourceQuestions,
      questions: sourceQuestions.map((q, index) => ({ id: String(index), header: '', question: q.title, isOther: true, isSecret: false, options: q.options.map(label => ({ label, description: '' })) })) };
    conversation.turns[0].items.push({ id, kind: 'question', text: 'Travel question', question }); refreshInput();
  };
  addQuestion('native-question');
  const pending = panel.locator('[data-question-status="pending"]');
  await expect(pending).toBeVisible();
  expect(await pending.evaluate(el => !!el.closest('details'))).toBe(false);
  await expect(panel.locator('details')).not.toHaveAttribute('open');
  const weights = await pending.locator('.assistant-question-option').evaluateAll(labels => labels.flatMap(label => {
    const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT), weights = [];
    while (walker.nextNode()) if (walker.currentNode.textContent.trim()) weights.push(getComputedStyle(walker.currentNode.parentElement).fontWeight);
    return weights;
  }));
  expect(new Set(weights)).toEqual(new Set([await pending.evaluate(el => getComputedStyle(el).fontWeight)]));
  expect(Number(await pending.locator('legend').evaluate(el => getComputedStyle(el).fontWeight))).toBeGreaterThan(Number(weights[0]));
  const radio=pending.getByRole('radio').first();
  const accents=await page.evaluate(async()=>[...(await import('/src/preferences.ts')).ACCENT_COLORS]);
  for(const theme of ['light','dark']) for(const accent of accents) {
    await page.evaluate(({theme,accent})=>{document.documentElement.dataset.theme=theme;document.documentElement.dataset.accent=accent;},{theme,accent});
    expect(await radio.evaluate(n=>getComputedStyle(n).accentColor)).toBe(await radio.evaluate(n=>{const probe=document.createElement('span');probe.style.color='var(--id-color-interaction)';n.after(probe);const color=getComputedStyle(probe).color;probe.remove();return color;}));
  }
  await page.evaluate(()=>{document.documentElement.dataset.theme='light';document.documentElement.dataset.accent='plum';});
  await pending.getByRole('radio', { name: '음식 탐방', exact: true }).check();
  if(screenshots) await pending.screenshot({path:'tmp/consistency-radio.png'});
  await capture('waiting');
  const submit = pending.getByRole('button', { name: 'Submit answers' });
  await submit.focus();
  await submit.press('Enter');
  const answered = panel.locator('[data-question-status="answered"]');
  await expect(answered).toContainText('음식 탐방');
  await capture('answered');
  const items = conversation.turns[0].items;
  items.push({ id: 'continued', kind: 'tool', text: 'Checking local food markets.', work: { kind: 'execute' }, status: 'completed' });
  const continued = panel.getByText('Checking local food markets.', { exact: false }).filter({ visible: true });
  await expect(continued).toBeVisible();
  await capture('continued');
  const expectBefore = async (record, following) => {
    await expect.poll(async () => record.evaluate((el, next) =>
      !!(el.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING), await following.elementHandle())).toBe(true);
  };
  await expect(message).toBeFocused();
  await expectBefore(answered, continued);
  await expect(panel.getByText('Litzio question answers (JSON):', { exact: false })).toHaveCount(0);
  expect(await panel.locator('.assistant-question-answer').evaluate(el => getComputedStyle(el).fontWeight)).toBe(weights[0]);
  await panel.getByRole('button', { name: 'Close assistant' }).click();
  addQuestion('host-question');
  await expect(trigger).toHaveAttribute('data-status', 'attention');
  await trigger.click();
  await page.setViewportSize({ width: 1440, height: 620 });
  await pending.getByRole('radio', { name: 'Write another answer' }).check();
  await pending.getByLabel('Your answer').fill('아이와 쉬는 시간을 넣어 주세요.');
  await expect.poll(() => transcript.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  await transcript.hover();
  await page.mouse.wheel(0, -240);
  await panel.getByRole('button', { name: /Jump to bottom$/ }).click();
  await expect.poll(distanceFromBottom).toBeLessThanOrEqual(2);
  await pending.getByRole('button', { name: 'Submit answers' }).click();
  await expect(panel.locator('[data-question-status="answered"]')).toHaveCount(2);
  await expect.poll(distanceFromBottom).toBeLessThanOrEqual(2);
  await expect(message).toBeFocused();
  await expectBefore(continued, answered.last());
  await page.setViewportSize({ width: 1440, height: 1000 });
  addQuestion('ended-question');
  conversation.turns[0].status = 'completed';
  await expect(pending.getByRole('radio', { name: '음식 탐방', exact: true })).toBeEnabled();
  await expect(panel.getByRole('button', { name: 'Conversation history' })).toBeEnabled();
  await panel.getByRole('button', { name: 'Conversation history' }).click();
  await panel.getByRole('button', { name: /^Travel planning/ }).click();
  await expect.poll(() => resumes).toBeGreaterThan(0);
  await expect(panel.locator('[data-question-status="answered"]').last()).toContainText('아이와 쉬는 시간을 넣어 주세요.');
  await expectBefore(answered.first(), continued);
  await expectBefore(continued, answered.last());
  await expect(panel.getByText('Litzio question answers (JSON):', { exact: false })).toHaveCount(0);
  await pending.getByRole('radio', { name: '음식 탐방', exact: true }).check();
  await pending.getByRole('button', { name: 'Submit answers' }).click();
  await expect(panel.locator('[data-question-status="answered"]')).toHaveCount(3);
  addQuestion('expired-question');
  const option = pending.getByRole('radio', { name: '음식 탐방', exact: true });
  await expect(option).toBeEnabled();
  await option.focus();
  items.at(-1).question.status = 'expired'; refreshInput();
  items.push({ id: 'final', kind: 'assistant', text: 'Here is your travel plan.' });
  const expired = panel.locator('[data-question-status="expired"]');
  await expect(expired.getByRole('status')).toHaveText('Response ended');
  await expectBefore(expired, panel.getByText('Here is your travel plan.', { exact: true }));
  await expect(message).toBeFocused();
  await page.setViewportSize({ width: 640, height: 1000 });
  expect(await panel.locator('.assistant-question').last().evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  conversation.turns[0].status = 'inProgress';
  conversation.turns[0].items.push({ id: 'permission-card', kind: 'question', text: '', question: {
    requestId: 'permission-card', turnId: 'travel-turn', delivery: 'blocking', status: 'pending', approval: true,
    questions: [{ id: 'decision', header: 'Permission request', question: '열린 폴더 밖의 문서를 읽도록 허용할까요?\nC:\\Documents\\outside.txt', isOther: false, isSecret: false,
      options: ['Allow once', 'Allow for this session', 'Reject'].map(label => ({ label, description: '' })) }] } });
  refreshInput();
  await expect(pending).toContainText('열린 폴더 밖의 문서');
  for (const theme of screenshots ? ['light', 'dark'] : ['light']) {
    await page.evaluate(({ prefix, theme }) => { localStorage.setItem(prefix + '.theme', theme); localStorage.setItem(prefix + '.uiLanguage', 'ko'); }, { prefix: brand.storagePrefix, theme });
    await page.reload();
    if (!await panel.isVisible()) await trigger.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(pending).toBeVisible();
    expect(await pending.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    if (screenshots) await page.screenshot({ path: `tmp/1536-evidence/approval-1440-${theme}.png`, style: ".activity-bar-status { visibility: hidden; }" });
  }
  await expect(pending.getByRole('radio')).toHaveCount(0);
  await expect(pending.getByRole('button', { name: /Submit answers|답변 제출/ })).toHaveCount(0);
  await pending.getByRole('button', { name: '허용', exact: true }).click();
  await expect.poll(() => approvalAnswers).toEqual([{ decision: { answers: ['Allow once'] } }]);
  await expect(panel.locator('[data-question-status="answered"]').last().getByText('허용', { exact: true })).toBeVisible();
  for (const [index, [label, translated]] of [['Allow for this session', '이번 세션 동안 허용'], ['Reject', '거절']].entries()) {
    const item = JSON.parse(JSON.stringify(conversation.turns[0].items.find(i => i.id === 'permission-card')));
    item.id = 'permission-' + index; item.question.requestId = item.id;
    item.question.status = 'pending'; delete item.question.answers;
    conversation.turns[0].items.push(item); refreshInput();
    await expect(pending).toBeVisible();
    const button = pending.getByRole('button', { name: translated, exact: true });
    await button.focus(); await button.press('Enter');
    await expect(panel.locator('[data-question-status="answered"]').last().getByText(translated, { exact: true })).toBeVisible();
    expect(approvalAnswers.at(-1)).toEqual({ decision: { answers: [label] } });
  }
  expect(approvalAnswers).toHaveLength(3);

}
