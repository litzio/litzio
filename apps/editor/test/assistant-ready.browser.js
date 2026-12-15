async (page, { expect, brand }) => {
  const defaults = { provider: 'codex', model: 'gpt-6-luna', reasoningEffort: 'low', permissionMode: 'opened-folders' };
  const thread = (id, title) => ({ ...defaults, id, title, folders: [], createdAt: 1, updatedAt: 1, turns: [] });
  const first = { ...thread('a', '주간 보고'), provider: 'copilot', model: 'auto', reasoningEffort: 'high', permissionMode: 'read-only' };
  const second = thread('b', '검토 의견');
  const third = thread('c', '회의 메모');
  const entries = [first, second, third], opened = [], sent = [], receipts = new Map();
  let releaseFirst, releaseSecond, releaseModels, releasePost, releaseTab, signedOut = false;
  const tabGate = new Promise(resolve => { releaseTab = resolve; });
  const postGate = new Promise(resolve => { releasePost = resolve; });
  const firstGate = new Promise(resolve => { releaseFirst = resolve; });
  const secondGate = new Promise(resolve => { releaseSecond = resolve; });
  const catalogGate = new Promise(resolve => { releaseModels = resolve; });
  await page.route('**/api/assistant/settings*', route => route.fulfill({ json: defaults }));
  await page.route('**/api/assistant/diagnostics*', route => route.fulfill({ json: signedOut
    ? { provider: 'copilot', connected: false, account: null, error: 'Authentication required.' }
    : { provider: 'codex', connected: true, account: {} } }));
  await page.route('**/api/assistant/models*', async route => {
    if (signedOut) return route.fulfill({ status: 503, json: { error: 'Authentication required.' } });
    await catalogGate;
    return route.fulfill({ json: { provider: 'codex', models: [{ ...defaults, displayName: 'Luna', supportedReasoningEfforts: [] }] } });
  });
  await page.route('**/api/assistant/conversations*', async route => {
    const request = route.request();
    if (request.method() === 'GET') {
      const id = request.url().split('?id=')[1], key = request.url().split('?submissionId=')[1];
      return route.fulfill({ json: key ? receipts.get(key) ?? { submission: { id: key, status: 'unknown' } }
        : id ? entries.find(entry => entry.id === id) : entries.map(({ turns, ...info }) => info) });
    }
    const body = request.postDataJSON();
    const conversation = entries.find(entry => entry.id === body.id);
    if (body.action === 'resume') {
      opened.push(body.id);
      if (conversation === first) await firstGate;
      if (conversation === third) await tabGate;
      if (conversation === second && opened.filter(id => id === second.id).length === 1) {
        await secondGate;
        return route.fulfill({ status: 404, json: { error: 'Conversation was not found.' } });
      }
      return route.fulfill({ json: conversation });
    }
    sent.push(body);
    const { submissionId: id } = body;
    if (body.message === '다음 초안') {
      receipts.set(id, { submission: { id, status: 'pending', conversationId: body.id } });
      await postGate;
    }
    const result = { submission: { id, conversationId: body.id, status: 'accepted' }, conversation };
    conversation.turns.push({ id, status: 'completed', items: [{ id, kind: 'user', submissionId: id, text: body.message }] });
    receipts.set(id, result);
    return route.fulfill({ json: result });
  });
  await page.evaluate(prefix => {
    localStorage.setItem(prefix + '.assistantConversation.v2', 'a');
    localStorage.setItem(prefix + '.uiLanguage', 'ko');
  }, brand.storagePrefix);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.reload();
  const panel = page.getByTestId('assistant-panel'), input = panel.getByRole('textbox', { name: '비서에게 메시지' });
  const open = page.locator('.title-actions .assistant-trigger');
  const history = panel.getByRole('button', { name: '대화 기록', exact: true });
  await open.click();
  await input.fill('첫 대화에만 보내기');
  await panel.getByRole('button', { name: '메시지 보내기' }).click();
  await expect(panel.locator('.assistant-submission')).toContainText('첫 대화에만 보내기');
  await input.fill('첫 대화 초안');
  await panel.getByRole('button', { name: '비서 닫기' }).click();
  await open.click();
  await expect(input).toHaveValue('첫 대화 초안');
  await history.click();
  await panel.locator('.assistant-history-open').filter({ hasText: second.title }).click();
  await expect(input).toHaveValue('');
  await input.fill('두 번째 대화에만 보내기');
  await input.press('Enter');
  await expect(panel.locator('.assistant-submission')).toContainText('두 번째 대화에만 보내기');
  await input.fill('다음 초안');
  expect(sent).toEqual([]);
  releaseFirst();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ id: 'a', provider: 'copilot', model: 'auto', reasoningEffort: 'high', permissionMode: 'read-only', message: '첫 대화에만 보내기' });
  await expect(input).toHaveValue('다음 초안');
  await expect(panel).not.toContainText('첫 대화에만 보내기');
  releaseSecond();
  await expect(panel.getByRole('alert')).toContainText('대화를 찾을 수 없습니다.');
  await expect(panel.locator('.assistant-submission')).toContainText('두 번째 대화에만 보내기');
  expect(sent).toHaveLength(1);
  await panel.getByRole('button', { name: '다시 시도' }).click();
  await expect(panel.locator('.assistant-turn')).toContainText('두 번째 대화에만 보내기');
  await expect(input).toHaveValue('다음 초안');
  // Use the browser's real AbortSignal deadline: the Host registered the POST before starting preparation.
  const timedOut = page.waitForEvent('requestfailed', request => request.method() === 'POST' && request.postDataJSON().message === '다음 초안');
  await input.press('Enter');
  await expect.poll(() => sent.length).toBe(3);
  expect(sent[2]).toMatchObject({ ...defaults, id: 'b', message: '다음 초안' });
  expect(opened).toEqual(['a', 'b', 'b']);
  await timedOut;
  await expect(history).toBeEnabled();
  await expect(panel.locator('.assistant-submission')).toContainText('전송 중…');
  releasePost();
  await expect(panel.locator('.assistant-submission')).toHaveCount(0);
  expect(sent).toHaveLength(3);
  releaseModels();
  await expect(panel.getByRole('button', { name: '모델 설정' })).toHaveText('Luna');
  // Moving an opening to a tab shares its restore and the queued message.
  await history.click();
  await panel.locator('.assistant-history-open').filter({ hasText: third.title }).click();
  await input.fill('탭으로 옮길 요청');
  await input.press('Enter');
  await page.getByTestId('activity-bar').locator('[data-activity-id="assistant"]').click();
  await page.getByTestId('assistant-roster').getByRole('button', { name: '회의 메모 더 보기', exact: true }).click();
  await page.getByRole('menuitem', { name: '탭으로 열기', exact: true }).click();
  const tab = page.getByTestId('assistant-tab');
  await expect(tab.locator('.assistant-submission')).toContainText('탭으로 옮길 요청');
  await tab.getByRole('textbox').fill('탭의 초안');
  releaseTab();
  await expect(tab.locator('.assistant-turn')).toContainText('탭으로 옮길 요청');
  await expect(tab.getByRole('textbox')).toHaveValue('탭의 초안');
  expect(opened.filter(id => id === 'c')).toHaveLength(1);
  expect(sent.filter(body => body.id === 'c')).toHaveLength(1);
  await expect(panel).not.toContainText('탭으로 옮길 요청');
  signedOut = true;
  await history.click();
  await panel.locator('.assistant-history-open').filter({ hasText: first.title }).click();
  await expect(input).toHaveValue('첫 대화 초안');
  await expect(panel.getByText('대화를 시작하려면 GitHub Copilot에 로그인하세요.')).toBeVisible();
  await expect(panel.getByRole('alert')).toHaveCount(1);
  await expect(panel).not.toContainText('Authentication required.');
  await page.evaluate(prefix => localStorage.removeItem(prefix + '.assistantConversation.v2'), brand.storagePrefix);
}
