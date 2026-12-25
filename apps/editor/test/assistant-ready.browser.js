async (page, { expect, brand, closeSettingsDialog }) => {
  const defaults = { provider: 'codex', model: 'gpt-6-luna', reasoningEffort: 'low', permissionMode: 'opened-folders' };
  const thread = (id, title) => ({ ...defaults, id, title, folders: [], createdAt: 1, updatedAt: 1, turns: [] });
  const first = { ...thread('a', '주간 보고'), provider: 'copilot', model: 'auto', reasoningEffort: 'high', permissionMode: 'read-only' };
  const second = thread('b', '검토 의견');
  const third = thread('c', '회의 메모');
  const missing = thread('missing', '삭제된 대화');
  const entries = [first, second, third, missing], opened = [], sent = [], receipts = new Map();
  let releaseFirst, releaseSecond, releaseModels, releasePost, releaseTab, signedOut = false;
  const tabGate = new Promise(resolve => { releaseTab = resolve; });
  const postGate = new Promise(resolve => { releasePost = resolve; });
  const firstGate = new Promise(resolve => { releaseFirst = resolve; });
  const secondGate = new Promise(resolve => { releaseSecond = resolve; });
  const catalogGate = new Promise(resolve => { releaseModels = resolve; });
  let settings = defaults, releaseNew, releaseRestart, closing = false;
  const newGate = new Promise(resolve => { releaseNew = resolve; });
  const restartGate = new Promise(resolve => { releaseRestart = resolve; });
  const unloaded = new Set();
  await page.route('**/api/assistant/settings*', route => {
    if (route.request().method() === 'PUT') settings = route.request().postDataJSON();
    return route.fulfill({ json: settings });
  });
  await page.route('**/api/assistant/environment*', route => route.fulfill({ json: { cwd: 'C:/assistant', skills: [] } }));
  const isSignedOut = route => signedOut && route.request().url().includes('provider=copilot');
  await page.route('**/api/assistant/diagnostics*', route => route.fulfill({ json: isSignedOut(route)
    ? { provider: 'copilot', connected: false, account: null, error: 'Authentication required.' }
    : { provider: 'codex', connected: true, account: {} } }));
  await page.route('**/api/assistant/models*', async route => {
    // Start can still have a cached catalog after sign-out.
    if (isSignedOut(route) && settings.provider === 'copilot') return route.fulfill({ json: { provider: 'copilot', models: [] } });
    if (isSignedOut(route)) return route.fulfill({ status: 503, json: { error: 'Authentication required.' } });
    await catalogGate;
    return route.fulfill({ json: { provider: 'codex', models: [{ ...defaults, displayName: 'Luna', defaultReasoningEffort: defaults.reasoningEffort, supportedReasoningEfforts: [] }] } });
  });
  await page.route('**/api/assistant/conversations*', async route => {
    const request = route.request();
    if (request.method() === 'GET') {
      const id = request.url().split('?id=')[1], key = request.url().split('?submissionId=')[1];
      if (closing && id === third.id) {
        closing = false;
        return route.fulfill({ status: 400, json: { error: 'The Host is closing.' } });
      }
      if (unloaded.has(id)) return route.fulfill({ status: 400, json: { error: 'Resume the conversation first.' } });
      return route.fulfill({ json: key ? receipts.get(key) ?? { submission: { id: key, status: 'unknown' } }
        : id ? entries.find(entry => entry.id === id) : entries.map(({ turns, ...info }) => info) });
    }
    const body = request.postDataJSON();
    if (body.action === 'upload-image') return route.fulfill({ json: { kind: 'image', name: 'draft.png', pastedImage: true, path: 'C:/assistant/draft.png' } });
    let conversation = entries.find(entry => entry.id === body.id);
    if (body.action === 'resume') {
      opened.push(body.id);
      if (conversation === missing) return route.fulfill({ status: 404, json: { error: 'Conversation was not found.' } });
      if (unloaded.delete(body.id)) await restartGate;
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
    if (!body.id) {
      receipts.set(id, { submission: { id, status: 'pending' } });
      await newGate;
      conversation = thread(entries.some(entry => entry.id === 'new') ? id : 'new', body.message);
      entries.push(conversation);
    }
    if (body.message === '접수 상태 조회') {
      receipts.set(id, { submission: { id, status: 'pending', conversationId: body.id } });
      return route.abort('aborted');
    }
    if (body.message === '다음 초안') {
      receipts.set(id, { submission: { id, status: 'pending', conversationId: body.id } });
      await postGate;
    }
    const result = { submission: { id, conversationId: conversation.id, status: 'accepted' }, conversation };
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
  const select = async title => {
    await history.click();
    await panel.locator('.assistant-history-open').filter({ hasText: title }).click();
  };
  const fresh = panel.getByRole('button', { name: '새 대화', exact: true });
  // Once opening has failed, the draft follows explicit navigation, including attachments.
  await select(missing.title);
  await expect(panel.getByRole('alert')).toContainText('대화를 찾을 수 없습니다.');
  await input.fill('계속 쓸 글');
  await input.evaluate(element => {
    const data = new DataTransfer();
    data.items.add(new File(['image'], 'draft.png', { type: 'image/png' }));
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  const image = panel.getByRole('button', { name: '이미지 1 제거' });
  await expect(image).toBeVisible();
  await fresh.click();
  await expect(input).toHaveValue('계속 쓸 글');
  await expect(image).toBeVisible();
  await image.click();
  await select(missing.title);
  await expect(panel.getByRole('alert')).toContainText('대화를 찾을 수 없습니다.');
  await panel.locator('.assistant-history-open').filter({ hasText: second.title }).click();
  await expect(input).toHaveValue('계속 쓸 글');
  // Saving defaults during a first send does not change which conversation receives its reply.
  await fresh.click();
  await input.fill('설정 저장 중 첫 메시지');
  await input.press('Enter');
  await expect(panel.locator('.assistant-submission')).toContainText('설정 저장 중 첫 메시지');
  await page.getByRole('button', { name: '설정', exact: true }).click();
  const dialog = page.getByTestId('settings-dialog');
  await dialog.getByRole('button', { name: '비서', exact: true }).click();
  await dialog.getByLabel('권한 모드', { exact: true }).selectOption('read-only');
  await expect.poll(() => settings.permissionMode).toBe('read-only');
  await closeSettingsDialog(page);
  await expect(panel.getByRole('button', { name: '권한 모드 설정' })).toHaveText('읽기 전용');
  releaseNew();
  await expect(panel.locator('.assistant-turn')).toContainText('설정 저장 중 첫 메시지');
  // A restarted Host knows the history, but has no live conversation on the first snapshot.
  await panel.getByRole('button', { name: '비서 닫기' }).click();
  unloaded.add('new');
  await open.click();
  await expect(panel).toContainText('대화 여는 중…');
  await input.fill('재시작 후 이어쓰기');
  await input.press('Enter');
  await expect(panel.locator('.assistant-submission')).toContainText('전송 대기 중…');
  releaseRestart();
  await expect(panel.locator('.assistant-turn').last()).toContainText('재시작 후 이어쓰기');
  expect(opened.filter(id => id === 'new')).toHaveLength(1);
  expect(sent.filter(body => body.id === 'new')).toHaveLength(1);
  // A deliberate lookup can rejoin an in-progress request without sending it again.
  await input.fill('접수 상태 조회');
  await input.press('Enter');
  await expect(panel.locator('.assistant-submission')).toContainText('확인 필요');
  await panel.getByRole('button', { name: '다시 시도' }).click();
  await expect(panel.locator('.assistant-submission')).toContainText('전송 중…');
  const uncertain = sent.at(-1).submissionId;
  receipts.set(uncertain, { submission: { id: uncertain, status: 'accepted', conversationId: 'new' } });
  entries.at(-1).turns.push({ id: uncertain, status: 'completed', items: [{ id: uncertain, kind: 'user', submissionId: uncertain, text: '접수 상태 조회' }] });
  await expect(panel.locator('.assistant-submission')).toHaveCount(0);
  expect(sent.filter(body => body.message === '접수 상태 조회')).toHaveLength(1);
  // Moving an opening to a tab shares its restore and the queued message.
  await select(third.title);
  await input.fill('탭으로 옮길 요청');
  await input.press('Enter');
  await input.fill('패널에서 쓰던 글');
  await page.getByTestId('activity-bar').locator('[data-activity-id="assistant"]').click();
  await page.getByTestId('assistant-roster').getByRole('button', { name: '회의 메모 더 보기', exact: true }).click();
  await page.getByRole('menuitem', { name: '탭으로 열기', exact: true }).click();
  const tab = page.getByTestId('assistant-tab');
  await expect(tab.locator('.assistant-submission')).toContainText('탭으로 옮길 요청');
  await expect(input).toHaveValue('패널에서 쓰던 글');
  await tab.getByRole('textbox').fill('탭의 초안');
  releaseTab();
  await expect(tab.locator('.assistant-turn')).toContainText('탭으로 옮길 요청');
  await expect(tab.getByRole('textbox')).toHaveValue('탭의 초안');
  expect(opened.filter(id => id === 'c')).toHaveLength(1);
  expect(sent.filter(body => body.id === 'c')).toHaveLength(1);
  await expect(panel).not.toContainText('탭으로 옮길 요청');
  // A closing Host returns the same HTTP status. Only the new Host's explicit response starts a restore.
  closing = true;
  await expect(tab.getByRole('alert')).toContainText('The Host is closing.');
  expect(opened.filter(id => id === 'c')).toHaveLength(1);
  unloaded.add('c');
  await expect.poll(() => opened.filter(id => id === 'c').length).toBe(2);
  await expect(tab.locator('.assistant-turn')).toContainText('탭으로 옮길 요청');
  await expect(tab.getByRole('textbox')).toHaveValue('탭의 초안');
  await expect(tab.getByRole('alert')).toHaveCount(0);
  signedOut = true;
  await select(first.title);
  await expect(input).toHaveValue('첫 대화 초안');
  const setupLine = panel.getByTestId('assistant-provider-setup');
  await expect(setupLine).toContainText('로그인 필요');
  await expect(setupLine.locator('[aria-description]')).toHaveAccessibleDescription('대화를 시작하려면 GitHub Copilot에 로그인하세요.');
  await expect(setupLine.getByTestId('assistant-cli-login')).toBeVisible();
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await expect(panel).not.toContainText('Authentication required.');
  await page.evaluate(prefix => localStorage.removeItem(prefix + '.assistantConversation.v2'), brand.storagePrefix);
  // Start reads only settings. Connecting the first provider updates the same start screen.
  settings = { ...defaults, provider: '', model: '', reasoningEffort: '' };
  signedOut = false;
  await page.route('**/api/document', route => route.fulfill({ json: { start: true } }));
  await page.evaluate(() => localStorage.removeItem('litzio.openTabs.v2'));
  let probes = 0;
  page.on('request', request => { if (/\/api\/assistant\/(models|diagnostics)/.test(request.url())) probes++; });
  await page.goto(page.url().split('/').slice(0, 3).join('/'));
  const start = page.getByTestId('document-start');
  const connect = start.getByRole('button', { name: 'AI 연결…' });
  await expect(connect).toBeVisible();
  expect(probes).toBe(0);
  await connect.click();
  await dialog.getByRole('button', { name: 'Codex 선택' }).click();
  await expect.poll(() => settings.provider).toBe('codex');
  await closeSettingsDialog(page);
  const prompt = start.getByRole('textbox', { name: '비서에게 시키기…' });
  const sendStart = start.getByRole('button', { name: '메시지 보내기' });
  await expect(prompt).toBeVisible();
  probes = 0;
  await page.reload();
  await expect(prompt).toBeVisible();
  expect(probes).toBe(0);
  await prompt.fill('  ');
  await expect(sendStart).toBeDisabled();
  await prompt.press('Enter');
  await prompt.fill('첫 요청');
  await prompt.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(panel).toBeHidden();
  const previousCount = sent.length;
  await prompt.evaluate(field => {
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    field.parentElement.querySelector('button').click();
  });
  await expect(panel.locator('.assistant-turn')).toContainText('첫 요청');
  expect(sent.slice(previousCount)).toEqual([expect.objectContaining({ ...defaults, message: '첫 요청' })]);
  expect(sent.at(-1).id).toBeUndefined();
  await expect(prompt).toHaveValue('');
  // A new request must not steer the responding conversation or take its draft.
  second.turns.push({ id: 'running', status: 'inProgress', items: [] });
  await select(second.title);
  await expect(panel.getByRole('button', { name: '응답 중단' })).toBeVisible();
  await input.fill('응답 중 초안');
  await prompt.fill('별도 요청');
  await sendStart.click();
  await expect(panel.locator('.assistant-turn')).toContainText('별도 요청');
  expect(sent.at(-1).id).toBeUndefined();
  await select(second.title);
  await expect(input).toHaveValue('응답 중 초안');
  signedOut = true;
  settings = { ...defaults, provider: 'copilot', model: 'auto' };
  await panel.getByRole('button', { name: '비서 닫기' }).click();
  await prompt.fill('연결 후 보낼 글');
  await prompt.press('Enter');
  await expect(setupLine).toContainText('로그인 필요');
  await expect(input).toHaveValue('연결 후 보낼 글');
  expect(sent).toHaveLength(previousCount + 2);
}
