async (page, { expect, brand, screenshots, openPath, assistantFixture, activeDocument }) => {
  const settings = { provider: 'codex', permissionMode: 'read-only', model: 'gpt-6-luna', reasoningEffort: 'low' };
  let conversation, receipt, resumes = 0;
  // #2346: from `listActivity` on, the list carries each conversation's activity, other conversations included.
  let listActivity = false, listReads = 0;
  const others = new Map(), rosterAnswers = [];
  const listed = () => [conversation, ...others.values()].filter(Boolean).map(({ turns, ...entry }) => {
    if (!listActivity || !turns) return entry;
    const input = entry.userInput;
    delete entry.userInput;
    // Like the Host, permission approvals and secret forms stay a summary.
    if (input) return { ...entry, activity: { status: 'waitingForUser', summary: input.questions[0].question,
      ...(input.approval || input.questions.some(q => q.isSecret) ? {} : { userInput: { requestId: input.requestId, turnId: input.turnId, questions: input.questions } }) } };
    return turns.some(turn => turn.status === 'inProgress') ? { ...entry, activity: { status: 'inProgress', summary: 'Run command' } } : entry;
  });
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
      if (body.action === 'answer' && others.has(body.id)) {
        // Already answered elsewhere: the Host refuses and the conversation stops waiting.
        rosterAnswers.push(body); delete others.get(body.id).userInput;
        return r.fulfill({ status: 400, json: { error: 'Question expired.' } });
      }
      if (body.action === 'answer') {
        if (listActivity) rosterAnswers.push(body);
        if (body.requestId.startsWith('permission-')) approvalAnswers.push(body.answers);
        expect(body.displayClient).toBeUndefined();
        const q = conversation.turns.flatMap(t => t.items).find(i => i.question?.requestId === body.requestId).question;
        q.status = 'answered'; q.answers = body.answers; refreshInput();
        if (q.delivery === 'async') {
          const questionAnswer = { requestId: q.requestId, turnId: q.turnId, answers: body.answers };
          const reply = {
            id: `user-${q.requestId}`, kind: 'user', userMessageSource: 'host', questionAnswer,
            text: 'Litzio question answers (JSON):\n' + JSON.stringify(questionAnswer),
          };
          const active = conversation.turns.find(turn => turn.status === 'inProgress');
          if (active) active.items.push(reply);
          else conversation.turns.push({ id: `answer-${q.requestId}`, status: 'completed', items: [reply] });
        }
      }
      if (body.action === 'resume') resumes++;
      return r.fulfill({ json: conversation });
    }
    const url = r.request().url();
    if (!url.includes('submissionId=') && !url.includes('?id=')) listReads++;
    return r.fulfill({ json: url.includes('submissionId=') ? receipt : url.includes('?id=') ? conversation : listed() });
  });
  await page.evaluate(prefix => { localStorage.removeItem(prefix + '.assistantConversation.v2'); localStorage.setItem(prefix + '.uiLanguage', 'en'); }, brand.storagePrefix);
  await page.reload(); await page.setViewportSize({ width: 1440, height: 1000 });
  await openPath(page, assistantFixture.document);
  const trigger = page.locator('.assistant-trigger'), panel = page.getByTestId('assistant-panel');
  const capture = async (stage, issue = 2121) => {
    if (!screenshots) return;
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      await page.screenshot({ path: `tmp/${issue}/after-${stage}-1440-${theme}.png`, style: ".activity-bar-status { visibility: hidden; }" });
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
  const invitation = '선호하시는 여행 방식에 맞춰 일정을 준비할게요.';
  conversation.turns[0].items.push({ id: 'invitation', kind: 'assistant', text: invitation });
  const pending = panel.locator('[data-question-status="pending"]');
  await expect(pending).toBeVisible();
  expect(await pending.evaluate(el => !!el.closest('details'))).toBe(false);
  await expect(panel.locator('details')).not.toHaveCount(0);
  await expect(panel.locator('details[open]')).toHaveCount(0);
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
  // The running step shows on the folded line; its row keeps its place in the order afterwards.
  await expect(panel.locator('.assistant-work-label').getByText('Checking local food markets.', { exact: true })).toBeVisible();
  const continued = panel.locator('.assistant-steps').filter({ hasText: 'Checking local food markets.' });
  await capture('continued');
  const expectBefore = async (record, following) => {
    await expect.poll(async () => record.evaluate((el, next) =>
      !!(el.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING), await following.elementHandle())).toBe(true);
  };
  await expect(message).toBeFocused();
  const invitationText = panel.getByText(invitation, { exact: true });
  await expectBefore(invitationText, answered);
  await expectBefore(answered, continued);
  await expect(panel.getByText('Litzio question answers (JSON):', { exact: false })).toHaveCount(0);
  expect(await panel.locator('.assistant-question-answer').evaluate(el => getComputedStyle(el).fontWeight)).toBe(weights[0]);
  await panel.getByRole('button', { name: 'Close assistant' }).click();
  addQuestion('host-question');
  await expect(page.getByTestId('activity-bar').locator('[data-activity-id="assistant"] .assistant-status')).toHaveAttribute('data-status', 'attention');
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
  await expectBefore(invitationText, answered.first());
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
  expect(await expired.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  conversation.turns = [{ id: 'travel-turn', status: 'inProgress', items: [] }];
  // #3028: the commentary that leads to a permission request stays above the folded work while the request waits.
  conversation.turns[0].items.push({ id: 'why', kind: 'assistant', phase: 'commentary', text: '비교하려면 폴더 밖의 원본이 필요합니다.' },
    { id: 'outside', kind: 'tool', text: 'Get-Content outside.txt', status: 'inProgress', work: { kind: 'execute' } });
  conversation.turns[0].items.push({ id: 'permission-card', kind: 'question', text: '', question: {
    requestId: 'permission-card', turnId: 'travel-turn', delivery: 'blocking', status: 'pending', approval: true,
    questions: [{ id: 'decision', header: 'Permission request', question: '열린 폴더 밖의 문서를 읽도록 허용할까요?\nC:\\Documents\\outside.txt', isOther: false, isSecret: false,
      options: ['Allow once', 'Allow for this session', 'Reject'].map(label => ({ label, description: '' })) }] } });
  refreshInput();
  await expect(pending).toContainText('열린 폴더 밖의 문서');
  await expect(panel.locator('.assistant-say')).toHaveText('비교하려면 폴더 밖의 원본이 필요합니다.');
  await expect(panel.locator('.assistant-say')).toHaveCSS('font-size', '14px');
  await expect(panel.locator('.assistant-work-label')).toHaveText('Ran 1 command');
  await expect(panel.locator('.assistant-progress')).toHaveText('Needs your attention');
  await expect(panel.locator('.assistant-progress')).not.toHaveClass(/sr-only/);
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


  // #2346: a roster row waiting on one plain choice question answers it in place. The document keeps the focus,
  // the row leaves waiting, and the same conversation shown in the panel shows the answer.
  const roster = page.getByTestId('assistant-roster'), rosterRow = title => roster.locator('.assistant-roster-open').filter({ hasText: title });
  conversation.turns[0].items.push({ id: 'roster-choice', kind: 'question', text: '', question: { requestId: 'roster-choice', turnId: 'travel-turn', delivery: 'blocking', status: 'pending',
    questions: [{ id: 'rows', header: '', question: '표 머리글을 두 줄로 둘까요?', isOther: false, isSecret: false,
      options: [{ label: '두 줄', description: '머리글 두 행을 그대로 둡니다.' }, { label: '한 줄', description: '' }] }] } });
  refreshInput();
  const tableOptions = ['머리글 행이 있는 첫 번째 표', '둘째 표', '셋째 표', '넷째 표'].map(label => ({ label, description: '' }));
  others.set('table-thread', { id: 'table-thread', title: '표 정리', folders: [], createdAt: 1, updatedAt: 0, turns: [], userInput: { requestId: 'table-choice', turnId: 'table-turn',
    questions: [{ id: 'table', header: '', question: '어느 표부터 정리할까요?', isOther: true, isSecret: false, options: tableOptions }] } });
  others.set('memo-thread', { id: 'memo-thread', title: '회의록 요약', folders: [], createdAt: 1, updatedAt: 0, turns: [] });
  others.set('secret-thread', { id: 'secret-thread', title: '배포 준비', folders: [], createdAt: 1, updatedAt: 0, turns: [], userInput: { requestId: 'secret', turnId: 'secret-turn',
    questions: [{ id: 'token', header: '', question: '배포 토큰을 입력해 주세요.', isOther: false, isSecret: true, options: [{ label: '예', description: '' }, { label: '아니요', description: '' }] }] } });
  listActivity = true;
  await page.getByTestId('activity-bar').locator('[data-activity-id="assistant"]').click();
  const choices = roster.getByRole('group', { name: '표 머리글을 두 줄로 둘까요?' });
  const refused = roster.getByRole('group', { name: '어느 표부터 정리할까요?' });
  await expect(choices.getByRole('button')).toHaveText(['두 줄', '한 줄']);
  await expect(refused.getByRole('button')).toHaveCount(4);
  await expect(roster.locator('.assistant-roster-answers'), 'A secret question is answered in its conversation').toHaveCount(2);
  await expect(panel.locator('[data-question-status="pending"]')).toContainText('표 머리글을 두 줄로 둘까요?');
  if (screenshots) {
    const viewport = page.viewportSize(), themeBefore = await page.locator('html').getAttribute('data-theme');
    const shot = (name, target = page) => target.screenshot({ path: `tmp/assistant-roster-answer-2346/${name}.png`, style: '.activity-bar-status { visibility: hidden !important; }' });
    const theme = value => page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, value);
    await theme('light'); await page.setViewportSize({ width: 1920, height: 1080 });
    await shot('1920-light');
    await page.setViewportSize({ width: 1440, height: 900 }); await theme('dark');
    await shot('1440-dark');
    await shot('1440-dark-roster', roster); await theme('light'); await shot('1440-light-roster', roster);
    const handle = page.getByRole('separator', { name: '탐색기 너비', exact: true }), sidebar = page.getByTestId('sidebar');
    const width = await sidebar.evaluate(element => element.getBoundingClientRect().width);
    await handle.focus();
    for (let step = 0; step < 40; step++) await page.keyboard.press('ArrowLeft');
    await theme('dark'); await shot('1440-dark-min-sidebar');
    while (await sidebar.evaluate(element => element.getBoundingClientRect().width) < width) await page.keyboard.press('ArrowRight');
    await theme(themeBefore); await page.setViewportSize(viewport);
  }
  const editing = activeDocument(page).locator('.tiptap[contenteditable="true"]');
  await page.getByTestId('view-visual').click();
  await editing.click();
  await choices.getByRole('button', { name: '두 줄 (Travel planning에 답하기)', exact: true }).click();
  await expect(panel.locator('[data-question-status="answered"]').last(), 'The open conversation shows the roster answer').toContainText('두 줄');
  await expect(choices).toHaveCount(0);
  await expect(rosterRow('Travel planning').locator('.assistant-history-mark')).toHaveAttribute('data-state', 'working');
  await expect(editing, 'A pointer answer leaves the document focused').toBeFocused();
  expect(rosterAnswers).toEqual([{ action: 'answer', id: 'travel-thread', turnId: 'travel-turn', requestId: 'roster-choice', answers: { rows: { answers: ['두 줄'] } } }]);
  // A list read keeps a focused choice; a refused keyboard answer names its reason at the row, which keeps the focus.
  const second = refused.getByRole('button', { name: '둘째 표 (표 정리에 답하기)', exact: true });
  await second.focus();
  const reads = listReads;
  await expect.poll(() => listReads).toBeGreaterThan(reads + 1);
  await expect(second).toBeFocused();
  await page.keyboard.press('Enter');
  const refusal = page.getByRole('alert').filter({ hasText: '이미 답했거나 더 이상 답할 수 없는 질문입니다.' });
  await expect(refusal).toBeVisible();
  await expect(refused, 'The list is read again after a refusal').toHaveCount(0);
  await expect(rosterRow('표 정리')).toBeFocused();
  await expect(rosterRow('표 정리')).toHaveAttribute('aria-describedby', await refusal.getAttribute('id'));
  expect(rosterAnswers.at(-1)).toEqual({ action: 'answer', id: 'table-thread', turnId: 'table-turn', requestId: 'table-choice', answers: { table: { answers: ['둘째 표'] } } });
  if (screenshots) {
    const themeBefore = await page.locator('html').getAttribute('data-theme');
    await page.locator('html').evaluate(html => { html.dataset.theme = 'light'; });
    await page.screenshot({ path: 'tmp/assistant-roster-answer-2346/1440-light-refused.png', style: '.activity-bar-status { visibility: hidden !important; }' });
    await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, themeBefore);
  }

  // #2609: ACP takes the answer only after its response ends. The choice made meanwhile is kept and sent once.
  conversation.provider = 'copilot';
  conversation.supportsSteering = false;
  conversation.turns = [{ id: 'travel-turn', status: 'inProgress', items: [
    { id: 'plan', kind: 'user', text: '여행 계획을 도와주세요.' },
    { id: 'ask', kind: 'tool', text: 'request_litzio_user_input', status: 'completed' },
  ] }];
  addQuestion('copilot-question');
  const prompt = '여행 방식을 선택하시면 그에 맞춰 일정을 짜 드릴게요.';
  conversation.turns[0].items.push({ id: 'prompt', kind: 'assistant', text: prompt });
  await page.reload();
  if (!await panel.isVisible()) await trigger.click();
  const choice = pending.getByRole('radio', { name: '음식 탐방', exact: true }), answerButton = pending.getByRole('button', { name: '답변 제출', exact: true });
  await choice.check();
  await expect(answerButton).toBeDisabled();
  const reason = page.getByText('지금 응답이 끝나면 제출할 수 있습니다.', { exact: true });
  await answerButton.locator('..').hover();
  await expect(reason).toBeVisible();
  if (screenshots) for (const theme of ['light', 'dark']) {
    await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, theme);
    await page.screenshot({ path: `tmp/2609/after-waiting-1440-${theme}.png`, style: '.activity-bar-status { visibility: hidden !important; }' });
  }
  conversation.turns[0].status = 'completed';
  await expect(answerButton).toBeEnabled();
  await expect(choice).toBeChecked();
  const promptText = panel.getByText(prompt, { exact: true });
  await expectBefore(promptText, pending);
  if (screenshots) await page.mouse.move(0, 0);
  await capture('waiting', 3000);
  await answerButton.click();
  await expect(answered).toContainText('음식 탐방');
  expect(rosterAnswers.at(-1)).toMatchObject({ requestId: 'copilot-question', answers: { 0: { answers: ['음식 탐방'] } } });
  const reply = '첫날에는 전통시장에서 지역 음식을 맛보세요.';
  conversation.turns.at(-1).items.push({ id: 'next', kind: 'assistant', text: reply });
  const next = panel.getByText(reply, { exact: true });
  await expect(next).toBeVisible();
  await capture('answered', 3000);
  await expectBefore(promptText, answered);
  await expectBefore(answered, next);
  if (screenshots) {
    for (const [width, height, theme] of [[1920, 1080, 'light'], [640, 1000, 'dark']]) {
      await page.setViewportSize({ width, height });
      await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, theme);
      await page.screenshot({ path: `tmp/3000/after-answered-${width}-${theme}.png`, style: '.activity-bar-status { visibility: hidden !important; }' });
    }
  }

  // #2971: same provider, steering available on this Host.
  conversation.supportsSteering = true;
  conversation.turns = [{ id: 'travel-turn', status: 'inProgress', items: [
    { id: 'plan', kind: 'user', text: '여행 계획을 도와주세요.' },
    { id: 'reply', kind: 'assistant', text: '여행 일정을 짜고 있어요. 선호하는 여행 방식을 알려 주세요.' },
  ] }];
  conversation.model = 'auto';
  conversation.copilot = { accountUsage: true, reasoningEffortSource: 'config', modes: [], currentMode: 'agent' };
  conversation.tokenUsage = { used: 8000, limit: 100000 };
  conversation.copilotUsage = { prompt: { totalTokens: 6800, inputTokens: 6400, outputTokens: 400 } };
  await page.route('**/api/assistant/diagnostics*summary=account-usage*', r => r.fulfill({ json: {
    provider: 'copilot', checkedAt: Date.now(), copilotLimits: [{ kind: 'premium_interactions', remaining: 75 }, { kind: 'chat', remaining: 62.5, resetsAt: 2145916800 }],
  } }));
  await page.route('**/api/assistant/models*', r => r.fulfill({ json: { provider: 'copilot', models: [
    { id: 'auto', model: 'auto', displayName: 'Auto', defaultReasoningEffort: 'medium', supportedReasoningEfforts: [] },
  ] } }));
  addQuestion('sdk-question');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  if (!await panel.isVisible()) await trigger.click();
  await pending.getByRole('radio', { name: '직접 입력' }).check();
  await pending.getByLabel('답변', { exact: true }).fill('아이와 쉬는 시간을 넣어 주세요.');
  await expect(panel.getByRole('button', { name: '응답 중단', exact: true })).toBeEnabled();
  await expect(panel.getByText('여행 일정을 짜고 있어요. 선호하는 여행 방식을 알려 주세요.', { exact: true })).toBeVisible();
  if (screenshots) for (const [width, height, theme] of [[1440, 900, 'light'], [1440, 900, 'dark'], [1920, 1080, 'light']]) {
    await page.setViewportSize({ width, height });
    await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, theme);
    await page.screenshot({ path: `tmp/2971/after-question-${width}-${theme}-ko.png`, style: '.activity-bar-status { visibility: hidden !important; }' });
  }
  if (screenshots) {
    for (const [width, height, theme] of [[1440, 900, 'light'], [1440, 900, 'dark'], [1920, 1080, 'light']]) {
      await page.setViewportSize({ width, height });
      await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, theme);
      await panel.getByRole('group', { name: '사용량', exact: true }).hover();
      await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('37.5% 사용');
      await page.screenshot({ path: `tmp/2971/after-ring-${width}-${theme}-ko.png`, style: '.activity-bar-status { visibility: hidden !important; }' });
      await page.mouse.move(0, 0);
    }
  }
  await expect(answerButton).toBeEnabled();
  const composer = panel.getByRole('textbox', { name: '비서에게 메시지', exact: true });
  await composer.fill('오후에 출발해 주세요.');
  await expect(panel.getByRole('button', { name: '방향 변경 보내기', exact: true })).toBeEnabled();
  await answerButton.click();
  await expect.poll(() => rosterAnswers.at(-1)).toMatchObject({ requestId: 'sdk-question', answers: { 0: { answers: ['아이와 쉬는 시간을 넣어 주세요.'] } } });
}
