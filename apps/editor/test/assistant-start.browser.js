async (page, { expect, brand, closeSettingsDialog, assistantFixture }) => {
  const defaults = { provider: 'codex', model: 'gpt-6-luna', reasoningEffort: 'low', permissionMode: 'opened-folders' };
  const thread = (id, title) => ({ ...defaults, id, title, folders: [], createdAt: 1, updatedAt: 1, turns: [] });
  const second = thread('b', '검토 의견');
  const entries = [second], sent = [];
  let settings, signedOut = false, readiness, releasePost;
  const delayed = '접수 대기 중 공급자 변경', another = '다른 대화에서 접수 확인';
  let releaseDelayed, accepted;
  const delayedPost = new Promise(resolve => { releaseDelayed = resolve; });
  const firstPost = new Promise(resolve => { releasePost = resolve; });
  const holdReadiness = () => {
    let release;
    readiness = new Promise(resolve => { release = resolve; });
    return release;
  };
  await page.route('**/api/assistant/settings*', route => {
    if (route.request().method() === 'PUT') settings = route.request().postDataJSON();
    return route.fulfill({ json: settings });
  });
  await page.route('**/api/assistant/diagnostics*', async route => {
    if (route.request().url().includes('summary=readiness')) await readiness;
    return route.fulfill({ json: signedOut ? { provider: 'copilot', connected: false, account: null }
      : { provider: 'codex', connected: true, account: {} } });
  });
  await page.route('**/api/assistant/models*', route => route.fulfill({ json: route.request().url().includes('provider=copilot')
    ? { provider: 'copilot', models: signedOut ? [] : [{ model: 'auto', displayName: 'Auto', defaultReasoningEffort: 'low', supportedReasoningEfforts: [] }] }
    : { provider: 'codex', models: [{ ...defaults, displayName: 'Luna', defaultReasoningEffort: 'low', supportedReasoningEfforts: [] }] } }));
  await page.route('**/api/assistant/conversations*', async route => {
    const request = route.request();
    if (request.method() === 'GET') {
      const key = request.url().split('?submissionId=')[1];
      if (key) return route.fulfill({ json: accepted?.submission.id === key ? accepted : { submission: { id: key, status: 'pending' } } });
      const id = request.url().split('?id=')[1];
      return route.fulfill({ json: id ? entries.find(entry => entry.id === id) : entries });
    }
    const body = request.postDataJSON();
    if (body.action === 'resume') return route.fulfill({ json: entries.find(entry => entry.id === body.id) });
    sent.push(body);
    if (sent.length === 1) await firstPost;
    const { submissionId: id } = body;
    if (body.message === delayed) await delayedPost;
    if (body.message === delayed || body.message === another) return route.fulfill({ json: { submission: { id, status: 'pending' } } });
    const conversation = thread(id, body.message);
    conversation.turns.push({ id, status: 'completed', items: [{ id, kind: 'user', submissionId: id, text: body.message }] });
    entries.push(conversation);
    return route.fulfill({ json: { submission: { id, conversationId: id, status: 'accepted' }, conversation } });
  });
  const panel = page.getByTestId('assistant-panel'), input = panel.getByRole('textbox', { name: '비서에게 메시지' });
  const setupLine = panel.getByTestId('assistant-provider-setup');
  const dialog = page.getByTestId('settings-dialog');
  const select = async title => {
    await panel.getByRole('button', { name: '대화 기록', exact: true }).click();
    await panel.locator('.assistant-history-open').filter({ hasText: title }).click();
  };
  // Start reads only settings. Connecting the first provider updates the same start screen.
  settings = { ...defaults, provider: '', model: '', reasoningEffort: '' };

  await page.route('**/api/document', route => route.fulfill({ json: { start: true, samples: { ko: assistantFixture.document } } }));
  await page.evaluate(prefix => {
    localStorage.removeItem('litzio.openTabs.v2');
    localStorage.setItem(prefix + '.uiLanguage', 'ko');
  }, brand.storagePrefix);
  await page.setViewportSize({ width: 1440, height: 900 });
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
  // The window owns both drafts. A reload must not silently submit either one.
  const openPanel = page.locator('.title-actions .assistant-trigger');
  const checking = () => page.waitForRequest(request => request.url().includes('summary=readiness'));
  const ready = page.waitForResponse(response => response.url().includes('summary=readiness'));
  await openPanel.click();
  await ready;
  await input.fill('평소 패널 초안');
  await page.reload();
  const resumePanel = holdReadiness();
  const panelCheck = checking();
  await openPanel.click();
  await panelCheck;
  await expect(input).toHaveValue('');
  await input.fill('준비 중 패널 초안');
  await page.reload();
  resumePanel();
  await openPanel.click();
  await expect(input).toHaveValue('');
  await panel.getByRole('button', { name: '비서 닫기' }).click();

  const resumeStart = holdReadiness();
  const startCheck = checking();
  await prompt.fill('준비 중 시작 요청');
  await prompt.press('Enter');
  await startCheck;
  await expect(input).toHaveValue('준비 중 시작 요청');
  await expect(prompt).toBeDisabled();
  await page.reload();
  resumeStart();
  await expect(prompt).toBeEditable();
  await expect(prompt).toHaveValue('');
  await openPanel.click();
  await expect(input).toHaveValue('');
  await expect(panel.locator('.assistant-submission')).toHaveCount(0);
  expect(sent).toHaveLength(0);
  await panel.getByRole('button', { name: '비서 닫기' }).click();
  await prompt.fill('  ');
  await expect(sendStart).toBeDisabled();
  await prompt.press('Enter');
  await prompt.fill('첫 요청');
  await prompt.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(panel).toBeHidden();
  expect(sent).toHaveLength(0);
  const release = holdReadiness();
  await prompt.evaluate(field => {
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    field.parentElement.querySelector('button').click();
  });
  await expect(input).toHaveValue('첫 요청');
  await expect(prompt).not.toBeEditable();
  await expect(sendStart).toBeDisabled();
  await expect(start.getByRole('status')).toContainText('전송 중');
  await expect(prompt).toHaveValue('첫 요청');
  release();
  await expect.poll(() => sent.length).toBe(1);
  await expect(prompt).toBeDisabled();
  await expect(sendStart).toBeDisabled();
  releasePost();
  await expect(panel.locator('.assistant-turn')).toContainText('첫 요청');
  await expect(prompt).toBeEditable();
  expect(sent).toEqual([expect.objectContaining({ ...defaults, message: '첫 요청' })]);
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
  // Interrupt the same readiness boundary using real panel and window controls.
  const interrupt = async text => {
    const resume = holdReadiness();
    await prompt.fill(text);
    await prompt.press('Enter');
    await expect(input).toHaveValue(text);
    await expect(prompt).toBeDisabled();
    return resume;
  };
  const afterNew = await interrupt('새 대화 전 글');
  await panel.getByRole('button', { name: '새 대화', exact: true }).click();
  await expect(prompt).toBeEditable();
  await expect(input).toHaveValue('새 대화 전 글');
  afterNew();

  const afterSwitch = await interrupt('전환 전 글');
  await select(second.title);
  await expect(input).toHaveValue('응답 중 초안');
  await expect(prompt).toHaveValue('전환 전 글');
  await expect(prompt).toBeEditable();
  afterSwitch();

  const afterClose = await interrupt('닫기 전 글');
  await panel.getByRole('button', { name: '비서 닫기' }).click();
  await expect(panel).toBeHidden();
  await expect(prompt).toHaveValue('닫기 전 글');
  await expect(prompt).toBeEditable();
  afterClose();

  const afterSettings = await interrupt('설정 열기 전 글');
  await page.getByRole('button', { name: '설정', exact: true }).click();
  await expect(dialog).toBeVisible();
  afterSettings();
  await closeSettingsDialog(page);
  await expect(panel.locator('.assistant-turn')).toContainText('설정 열기 전 글');
  expect(sent.slice(2).map(body => body.message)).toEqual(['설정 열기 전 글']);

  signedOut = true;
  settings = { ...defaults, provider: 'copilot', model: 'auto' };
  await panel.getByRole('button', { name: '비서 닫기' }).click();
  await prompt.fill('연결 후 보낼 글');
  await prompt.press('Enter');
  await expect(setupLine).toContainText('로그인 필요');
  await expect(input).toHaveValue('연결 후 보낼 글');
  await expect(prompt).toBeEditable();
  expect(sent).toHaveLength(3);

  signedOut = false;
  settings = defaults;
  await panel.getByRole('button', { name: '비서 닫기' }).click();
  // Wait for the actual transport deadline, then change defaults before the Host confirms acceptance.
  const timedOut = page.waitForEvent('requestfailed', request => request.method() === 'POST' && request.postDataJSON().message === delayed);
  await prompt.fill(delayed);
  await prompt.press('Enter');
  await timedOut;
  const id = sent.at(-1).submissionId;
  const provider = panel.getByRole('button', { name: 'AI 공급자 설정' });
  const changeDefault = async (value, label) => {
    await page.getByRole('button', { name: '설정', exact: true }).click();
    await dialog.getByRole('button', { name: '비서', exact: true }).click();
    await dialog.getByLabel('기본 AI 공급자', { exact: true }).selectOption(value);
    await expect.poll(() => settings.provider).toBe(value);
    await closeSettingsDialog(page);
    await expect(provider).toHaveText(label);
    await expect(prompt).toBeDisabled();
  };
  const accept = (id, text) => {
    const delivered = thread(id, text);
    delivered.turns.push({ id, status: 'completed', items: [{ id, kind: 'user', submissionId: id, text }] });
    entries.push(delivered);
    accepted = { submission: { id, status: 'accepted', conversationId: id }, conversation: delivered };
  };
  await expect(panel.locator('.assistant-submission')).toContainText(delayed);
  await changeDefault('copilot', 'GitHub Copilot');
  accept(id, delayed);
  releaseDelayed();
  await expect(prompt).toBeEditable();
  await expect(panel.locator('.assistant-turn')).toContainText(delayed);
  await expect(provider).toHaveText('Codex');
  expect(sent.filter(body => body.message === delayed)).toHaveLength(1);

  // Leaving the submission scope changes the destination, not the lifetime of the receipt lookup.
  await prompt.fill(another);
  await sendStart.click();
  await expect(panel.locator('.assistant-submission')).toContainText(another);
  const otherId = sent.at(-1).submissionId;
  await changeDefault('codex', 'Codex');
  await select(second.title);
  await expect(input).toHaveValue('응답 중 초안');
  await expect(input).toHaveAttribute('placeholder', '진행 중인 작업의 방향을 바꿀 메시지…');
  await input.fill('다른 대화의 새 초안');
  accept(otherId, another);
  await expect(prompt).toBeEditable();
  await expect(input).toHaveValue('다른 대화의 새 초안');
  await expect(panel.locator('.assistant-turn')).not.toContainText(another);
  const afterDocument = await interrupt('문서 열기 전 글');
  await start.getByRole('button', { name: '샘플 문서 열기' }).click();
  await expect(start).toHaveCount(0);
  afterDocument();
  await expect(panel.locator('.assistant-turn')).toContainText('문서 열기 전 글');
  expect(sent.slice(5).map(body => body.message)).toEqual(['문서 열기 전 글']);
}
