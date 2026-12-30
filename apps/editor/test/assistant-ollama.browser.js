async (page, { closeSettingsDialog, expect, screenshots, brand }) => {
  // #1917: Ollama as the third AI provider — its settings row, diagnostics with the three reasons it cannot be used,
  // the address it is reached at, and the composer's provider choice. Synthetic Host values only.
  // An earlier scenario may leave its remembered conversation; this one starts with none.
  await page.evaluate(prefix => { localStorage.setItem(prefix + '.uiLanguage', 'ko'); localStorage.setItem(prefix + '.theme', 'light'); localStorage.removeItem(prefix + '.assistantConversation.v2'); }, brand.storagePrefix);
  let settings = { provider: 'codex', model: 'gpt-6-luna', reasoningEffort: 'low', permissionMode: 'full-access', responseLanguage: 'ko', ollamaUrl: 'http://localhost:11434' };
  const writes = [];
  const efforts = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map(reasoningEffort => ({ reasoningEffort, description: '' }));
  const acp = { reasoningEffortSource: 'config', reasoningEfforts: efforts, currentMode: 'agent', modes: [{ id: 'agent', name: 'Agent', description: '' }, { id: 'plan', name: 'Plan', description: '' }] };
  const catalogs = {
    codex: { provider: 'codex', updatedAt: 1, models: [{ id: 'luna', model: 'gpt-6-luna', displayName: 'GPT Luna', description: '', defaultReasoningEffort: 'low', supportedReasoningEfforts: [{ reasoningEffort: 'low', description: '' }] }] },
    copilot: { provider: 'copilot', updatedAt: 1, copilot: { ...acp, reasoningEffortSource: 'cli', reasoningEfforts: undefined }, models: [{ id: 'auto', model: 'auto', displayName: 'Auto', description: '', defaultReasoningEffort: 'medium', supportedReasoningEfforts: efforts }] },
    ollama: { provider: 'ollama', updatedAt: 1, copilot: { ...acp, reasoningEfforts: [] }, models: [
      { model: 'sample-toggle', defaultReasoningEffort: 'medium', supportedReasoningEfforts: [{ reasoningEffort: 'none', description: 'Thinking off' }, { reasoningEffort: 'medium', description: 'Thinking on' }] },
      { model: 'sample-levels', defaultReasoningEffort: 'low', supportedReasoningEfforts: efforts.filter(value => ['low', 'high'].includes(value.reasoningEffort)) },
      { model: 'sample-hidden', defaultReasoningEffort: '', supportedReasoningEfforts: [] },
    ].map(model => ({ ...model, id: model.model, displayName: model.model, description: '' })) },
  };
  let ollama = 'ok', cliMissing = false, diagnosticReads = 0;
  const providerReads = [];
  const cli = { path: 'C:\\Example\\bin\\copilot.exe', version: '1.0.114', versionStatus: 'current', latestVersion: '1.0.114', latestCheckedAt: 1793590000000 };
  const copilotCli = () => cliMissing ? { path: null, version: null, versionStatus: 'unknown', updateUnavailable: 'missing' } : cli;
  const diagnostics = provider => provider === 'ollama' ? {
    provider, checkedAt: 1793590000000, ...copilotCli(), connected: ollama === 'ok' && !cliMissing,
    ollama: { url: settings.ollamaUrl, models: ollama === 'unreachable' ? null : ollama === 'no-models' ? 0 : 2,
      unavailable: ollama !== 'ok' ? ollama : cliMissing ? 'cli-missing' : undefined },
    ...(ollama === 'ok' && !cliMissing ? {} : { error: 'Synthetic Host message' }),
  } : provider === 'copilot' ? { provider, checkedAt: 1793590000000, ...copilotCli(), connected: !cliMissing }
    : { provider, checkedAt: 1793590000000, path: 'C:\\Example\\bin\\codex.exe', version: 'codex-cli 0.172.0', versionStatus: 'current', connected: true, account: { type: 'apiKey' }, mcp: [], rateLimits: [] };
  // Scenarios run in a VM context without URL: read the query by pattern.
  const provider = route => /[?&]provider=([a-z]+)/.exec(route.request().url())?.[1] ?? settings.provider;
  await page.route('**/api/assistant/settings*', route => {
    if (route.request().method() === 'PUT') { settings = route.request().postDataJSON(); writes.push(settings); }
    return route.fulfill({ json: settings });
  });
  await page.route('**/api/assistant/models*', route => { providerReads.push(route.request().url()); return route.fulfill({ json: catalogs[provider(route)] }); });
  await page.route('**/api/assistant/environment*', route => route.fulfill({ json: { cwd: 'C:\\Example\\assistant', instructions: 'C:\\Example\\assistant\\AGENTS.md', skills: [] } }));
  await page.route('**/api/assistant/diagnostics*', route => {
    if (provider(route) === 'ollama' && !route.request().url().includes('cache=prefer')) diagnosticReads++;
    providerReads.push(route.request().url());
    return route.fulfill({ json: diagnostics(provider(route)) });
  });
  await page.route('**/api/assistant/provider-update*', route => route.fulfill({ json: { provider: provider(route) === 'codex' ? 'codex' : 'copilot', status: 'idle', output: '' } }));
  // No history on this Host: the list is empty and any conversation action finds nothing.
  await page.route('**/api/assistant/conversations*', route => route.fulfill(route.request().method() === 'GET' ? { json: [] } : { status: 400, json: { error: 'Conversation was not found.' } }));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.reload();
  const dialog = page.getByTestId('settings-dialog');
  const capture = async (name, target = dialog) => { if (screenshots) { await page.mouse.move(0, 999); await target.screenshot({ path: `tmp/1917/${name}.png` }); } };
  await page.getByRole('button', { name: '설정', exact: true }).click();
  await page.getByRole('navigation', { name: '설정 분류' }).getByRole('button', { name: '비서', exact: true }).click();

  // Three provider rows of the same parts; the removed Copilot model source and its address row are gone.
  // #2724: the default provider's row first; the others fold under one group and Ollama is not checked until opened.
  const rows = ['Codex 모델', 'Copilot 모델', 'Ollama 모델'].map(name => dialog.getByRole('button', { name, exact: true }));
  await expect(rows[0]).toBeVisible();
  await expect(rows[2]).toBeHidden();
  await dialog.getByRole('button', { name: '다른 AI 연결', exact: true }).click();
  for (const row of rows) await expect(row).toBeVisible();
  await expect(rows[2]).toHaveText(/Ollama/);
  await expect(dialog.getByLabel('Copilot 모델 출처', { exact: true })).toHaveCount(0);
  await expect(dialog.getByTestId('ollama-url')).toHaveCount(0);
  const ollamaRow = rows[2].locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " shared-row ")]');
  await expect(ollamaRow).not.toContainText('사용 가능');
  expect(diagnosticReads).toBe(0);
  await expect(dialog.getByLabel('기본 AI 공급자', { exact: true }).locator('option')).toHaveText(['미지정', 'GitHub Copilot', 'Codex', 'Ollama']);
  await capture('settings-1440-light-ko');

  // Diagnostics: address, connection with the installed model count, how it runs, and the Copilot CLI that runs it.
  await ollamaRow.getByRole('button', { name: '진단', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Ollama 진단', exact: true })).toBeVisible();
  await expect(dialog).toContainText('연결됨 · 모델 2개');
  await expect(dialog).toContainText('Copilot CLI로 실행');
  await expect(dialog).toContainText('1.0.114');
  await expect(dialog.getByTestId('assistant-cli-update')).toBeVisible();
  await capture('diagnostics-1440-light-ko');

  // The address is fixed here, with the same validation and commit as before.
  const address = dialog.getByTestId('ollama-url');
  await expect(address).toHaveValue('http://localhost:11434');
  const writesBefore = writes.length;
  await address.fill('localhost:11434?x=1');
  await address.press('Tab');
  await expect(address).toHaveAttribute('aria-invalid', 'true');
  await expect(address).toHaveAccessibleDescription('http:// 또는 https:// 주소를 입력하세요.');
  expect(writes.length).toBe(writesBefore);
  const readsBefore = diagnosticReads;
  await address.fill('http://127.0.0.1:11500/');
  await address.press('Enter');
  await expect.poll(() => settings.ollamaUrl).toBe('http://127.0.0.1:11500');
  await expect(address).not.toHaveAttribute('aria-invalid', 'true');
  await expect.poll(() => diagnosticReads, { message: 'a new address re-reads Ollama' }).toBeGreaterThan(readsBefore);
  expect(settings).toMatchObject({ provider: 'codex', model: 'gpt-6-luna' });
  expect('copilotModelSource' in settings).toBe(false);

  const fact = label => dialog.locator('dl').filter({ has: page.locator('dt').getByText(label, { exact: true }) });
  const connection = fact('연결'), cliRow = fact('Copilot CLI');
  const checkReason = async (row, reason) => {
    const status = row.locator('[tabindex="0"][aria-description]');
    await expect(status).toHaveAccessibleDescription(reason);
    await status.hover();
    await expect(page.locator('[data-slot=tooltip-content][data-open]').filter({ hasText: reason })).toBeVisible();
  };
  const rerun = () => dialog.getByRole('button', { name: '다시 진단', exact: true }).click();
  const unreachableReason = 'Ollama에 연결할 수 없습니다. 주소와 Ollama 실행 여부를 확인하세요.';
  const missingReason = 'Copilot CLI가 설치돼 있지 않습니다. Ollama는 Copilot CLI로 실행합니다.';
  for (const [state, reason] of [['unreachable', unreachableReason], ['no-models', 'Ollama에 받아 둔 모델이 없습니다.']]) {
    ollama = state;
    await rerun();
    await checkReason(connection, reason);
    await expect(dialog).not.toContainText('Synthetic Host message');
    await capture(`diagnostics-${state}-1440-light-ko`);
  }
  ollama = 'ok';
  cliMissing = true;
  await rerun();
  await expect(connection.locator('dd')).toHaveText('연결됨 · 모델 2개');
  await checkReason(cliRow, missingReason);
  await expect(dialog).not.toContainText('Synthetic Host message');
  await expect(cliRow.getByRole('button', { name: '업데이트', exact: true })).toBeDisabled();
  await capture('diagnostics-cli-missing-1440-light-ko');
  if (screenshots) {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; document.documentElement.style.colorScheme = 'dark'; });
    await capture('diagnostics-cli-missing-1440-dark-ko');
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; document.documentElement.style.colorScheme = 'light'; });
  }

  ollama = 'unreachable';
  await rerun();
  await checkReason(connection, unreachableReason);
  await checkReason(cliRow, missingReason);
  await capture('diagnostics-unreachable-cli-missing-1440-light-ko');
  ollama = 'ok';
  await rerun();
  await expect(connection.locator('dd')).toHaveText('연결됨 · 모델 2개');
  // The settings row shows the same reason in its status tooltip.
  await dialog.getByRole('button', { name: '돌아가기: 비서', exact: true }).click();
  // #2724: a missing CLI is neutral, not unavailable.
  await expect(ollamaRow).toContainText('설치 안 됨');
  await ollamaRow.getByText('설치 안 됨', { exact: true }).hover();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('Copilot CLI가 설치돼 있지 않습니다.');
  cliMissing = false;

  // #3015: as the default, Ollama's row names the Copilot CLI it runs through; the Copilot row shows the same CLI's version.
  const copilotRow = dialog.locator('.shared-row').filter({ has: page.getByRole('button', { name: 'Copilot 모델', exact: true }) });
  await expect(copilotRow.getByTestId('assistant-provider-version')).toHaveCount(0);
  Object.assign(cli, { versionStatus: 'available', latestVersion: '1.0.115' });
  await dialog.getByLabel('기본 AI 공급자', { exact: true }).selectOption('ollama');
  const before = providerReads.filter(url => url.includes('provider=copilot')).length;
  await expect(ollamaRow.getByTestId('assistant-provider-version')).toHaveText('Copilot CLI 새 버전 1.0.115 있음 · 지금 1.0.114');
  await expect(copilotRow.getByTestId('assistant-provider-version')).toHaveText('새 버전 1.0.115 있음 · 지금 1.0.114');
  for (const row of [ollamaRow, copilotRow]) await expect(row.getByTestId('assistant-cli-update')).toBeEnabled();
  expect(providerReads.filter(url => url.includes('provider=copilot'))).toHaveLength(before);
  await capture('versions-shared-1440-light-ko');
  Object.assign(cli, { versionStatus: 'current', latestVersion: '1.0.114' });

  // #2724: back to no default, the question checks nothing, not even a provider opened before that was not healthy.
  ollama = 'unreachable';
  const defaultChoice = dialog.getByLabel('기본 AI 공급자', { exact: true });
  const question = dialog.getByText('어떤 AI를 사용할까요?', { exact: true });
  const pick = name => dialog.getByRole('button', { name: `${name} 선택`, exact: true });
  const readsBeforeUnset = providerReads.length;
  await defaultChoice.selectOption('');
  await expect(question).toBeVisible();
  // Choosing Codex reads Codex: an Ollama read on the way back to the question would come before it.
  await pick('Codex').click();
  await expect.poll(() => settings.provider).toBe('codex');
  expect(providerReads.slice(readsBeforeUnset).filter(url => url.includes('provider=ollama'))).toEqual([]);
  // The address saved in the first setup goes over the Host's latest settings: a default and a permission another
  // window saved meanwhile stay, and this screen takes them.
  await defaultChoice.selectOption('');
  await expect(question).toBeVisible();
  await pick('Ollama').click();
  const firstAddress = dialog.getByTestId('ollama-url');
  await expect(firstAddress).toBeVisible();
  const writesBeforeAddress = writes.length, addressBefore = settings.ollamaUrl;
  settings = { ...settings, provider: 'copilot', model: 'auto', reasoningEffort: 'medium', permissionMode: 'read-only' };
  await firstAddress.fill('http://127.0.0.1:11600');
  const answered = page.waitForResponse(response => response.url().includes('/api/assistant/settings'));
  await firstAddress.press('Enter');
  await answered;
  expect(settings).toMatchObject({ provider: 'copilot', permissionMode: 'read-only', ollamaUrl: addressBefore });
  await expect(defaultChoice).toHaveValue('copilot');
  await expect(question).toHaveCount(0);
  expect(writes.length).toBe(writesBeforeAddress);
  // Still no default: only the address changes, over a permission another window changed.
  await defaultChoice.selectOption('');
  await expect(question).toBeVisible();
  await pick('Ollama').click();
  await expect(firstAddress).toBeVisible();
  settings = { ...settings, permissionMode: 'opened-folders' };
  await firstAddress.fill('http://127.0.0.1:11600');
  await firstAddress.press('Enter');
  await expect.poll(() => settings.ollamaUrl).toBe('http://127.0.0.1:11600');
  expect(settings).toMatchObject({ provider: '', permissionMode: 'opened-folders' });
  settings = { ...settings, permissionMode: 'full-access' };
  await pick('Codex').click();
  await expect.poll(() => settings.provider).toBe('codex');
  ollama = 'ok';

  // The composer offers Ollama third; choosing it lists Ollama's models.
  await closeSettingsDialog(page);
  await page.getByRole('button', { name: /^비서(?: — |$)/ }).first().click();
  const panel = page.getByTestId('assistant-panel');
  const choice = panel.getByRole('button', { name: 'AI 공급자 설정', exact: true });
  await expect(choice).toHaveText('Codex');
  // #2713: fixing the address from the panel saves a setting; the draft keeps Ollama instead of the Codex default.
  ollama = 'unreachable';
  await panel.locator('textarea').fill('로컬 질문');
  await choice.click();
  await page.getByRole('menuitem', { name: 'Ollama', exact: true }).click();
  const setupLine = panel.getByTestId('assistant-provider-setup');
  await expect(setupLine).toContainText('서버 연결 필요');
  await setupLine.getByRole('button', { name: '주소 설정', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ollama 진단', exact: true })).toBeVisible();
  ollama = 'ok';
  const reread = page.waitForResponse(response => response.url().includes('/api/assistant/settings') && response.request().method() === 'GET');
  await address.fill('http://127.0.0.1:11434');
  await address.press('Enter');
  await expect.poll(() => settings.ollamaUrl).toBe('http://127.0.0.1:11434');
  await reread;
  await closeSettingsDialog(page);
  await expect(setupLine).toHaveCount(0);
  await expect(choice).toHaveText('Ollama');
  await expect(panel.locator('textarea')).toHaveValue('로컬 질문');
  await panel.locator('textarea').fill('');
  await choice.click();
  await page.getByRole('menuitem', { name: 'Codex', exact: true }).click();
  await expect(choice).toHaveText('Codex');
  await choice.click();
  await expect(page.getByRole('menuitem')).toHaveText([/^GitHub Copilot/, /^Codex/, /^Ollama/]);
  if (screenshots) {
    // #2724: the panel's provider list with each provider's description, light and dark, and in the narrow window.
    const theme = value => page.evaluate(next => { document.documentElement.dataset.theme = next; document.documentElement.style.colorScheme = next; }, value);
    for (const [name, width, height, mode] of [['1440-light', 1440, 1000, 'light'], ['1440-dark', 1440, 1000, 'dark'], ['640-dark', 640, 900, 'dark']]) {
      await page.keyboard.press('Escape');
      await page.setViewportSize({ width, height }); await theme(mode);
      await choice.click();
      await expect(page.getByRole('menuitem')).toHaveCount(3);
      await page.mouse.move(0, 0);
      await page.screenshot({ path: `tmp/2724/panel-providers-${name}-ko.png` });
    }
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1440, height: 1000 }); await theme('light');
    await choice.click();
  }
  await page.getByRole('menuitem', { name: 'Ollama', exact: true }).click();
  await expect(choice).toHaveText('Ollama');
  await expect(panel.getByRole('button', { name: '모델 설정', exact: true })).toHaveText('sample-toggle');
  await expect(panel.getByRole('button', { name: '세션 모드 설정', exact: true })).toBeVisible();
  const effort = panel.getByRole('button', { name: '추론 강도 설정', exact: true });
  const snapshot = async name => { if (screenshots) await page.screenshot({ path: `tmp/1939/${name}.png` }); };
  const modelButton = panel.getByRole('button', { name: '모델 설정', exact: true });
  await expect(effort).toHaveText('생각 켬');
  await snapshot('toggle-1440');
  await effort.click();
  await expect(page.getByRole('menuitem')).toHaveText(['생각 끔', '생각 켬']);
  await snapshot('toggle-open-1440');
  await page.getByRole('menuitem', { name: '생각 끔', exact: true }).click();
  await modelButton.click();
  await page.getByRole('menuitem', { name: 'sample-levels' }).click();
  await expect(effort).toHaveText('낮음');
  await effort.click();
  await expect(page.getByRole('menuitem')).toHaveText(['낮음', '높음']);
  await snapshot('levels-1440');
  await page.getByRole('menuitem', { name: '높음' }).click();
  await modelButton.click();
  await page.getByRole('menuitem', { name: 'sample-hidden' }).click();
  await expect(effort).toHaveCount(0);
  await snapshot('hidden-1440');
  if (screenshots) {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await snapshot('hidden-1920');
    await page.setViewportSize({ width: 640, height: 900 });
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; document.documentElement.style.colorScheme = 'dark'; });
    await snapshot('hidden-640-dark');
    await page.setViewportSize({ width: 1440, height: 1000 });
    await snapshot('hidden-1440-dark');
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; document.documentElement.style.colorScheme = 'light'; });
  }
  if (screenshots) {
    // Capture only: settings beside the panel at the owner's main width, the dark theme and the minimum width.
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.getByRole('button', { name: '설정', exact: true }).click();
    await page.getByRole('navigation', { name: '설정 분류' }).getByRole('button', { name: '비서', exact: true }).click();
    await page.screenshot({ path: 'tmp/1917/settings-panel-1920-light-ko.png' });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await closeSettingsDialog(page);
    await panel.getByRole('button', { name: '비서 닫기', exact: true }).click();
    await page.getByRole('button', { name: '설정', exact: true }).click();
    await page.getByRole('navigation', { name: '설정 분류' }).getByRole('button', { name: '비서', exact: true }).click();
    await dialog.getByRole('button', { name: '다른 AI 연결', exact: true }).click();
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; document.documentElement.style.colorScheme = 'dark'; });
    await ollamaRow.getByRole('button', { name: '진단', exact: true }).click();
    await capture('diagnostics-1440-dark-ko');
    await page.setViewportSize({ width: 640, height: 900 });
    expect(await page.locator('.settings-content').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await capture('diagnostics-640-dark-ko');
  }
}
