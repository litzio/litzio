async (page, { modelMenu, closeSettingsDialog, expect, openPath, assistantFixture, screenshots, brand }) => {
  // Regression: activate in Korean, then switch to English without reactivation.
  await page.evaluate(prefix => {
    localStorage.setItem(prefix + '.uiLanguage', 'ko');
    localStorage.removeItem(prefix + '.sidebarWidth');
    localStorage.removeItem(prefix + '.document-panelWidth');
    localStorage.removeItem(prefix + '.assistantConversation.v2');
  }, brand.storagePrefix);
  // No model or account is used by browser tests; Host lifecycle is covered headlessly.
  let settings = { provider: 'codex', permissionMode: 'opened-folders', model: 'gpt-6.1-sol', reasoningEffort: 'medium' };
  const models = [{ id: 'sol', model: 'gpt-6.1-sol', displayName: 'GPT Sol', description: 'General model', defaultReasoningEffort: 'medium', supportedReasoningEfforts: ['medium', 'high'].map(reasoningEffort => ({ reasoningEffort })) },
    { id: 'luna', model: 'gpt-6-luna', displayName: 'GPT Luna', description: 'Fast model', defaultReasoningEffort: 'low', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] }];
  const copilotOptions = { reasoningEffortSource: 'cli', currentMode: 'agent', modes: [{ id: 'agent', name: 'Agent', description: '' }, { id: 'plan', name: 'Plan', description: '' }] };
  const copilotModels = ['auto', 'copilot-model'].map(id => ({ id, model: id, displayName: id === 'auto' ? 'Auto' : 'Copilot fixture model', description: '', supportedReasoningEfforts: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map(reasoningEffort => ({ reasoningEffort })), defaultReasoningEffort: 'medium' }));
  let refreshes = 0;
  const settingsWrites = [];
  let writeGate, failSave = false;
  await page.route('**/api/assistant/settings*', async route => {
    if (route.request().method() === 'PUT') {
      const next = route.request().postDataJSON(); settingsWrites.push(next);
      await writeGate;
      if (failSave) { failSave = false; return route.fulfill({ status: 503, json: { error: 'Fixture save failure' } }); }
      settings = next;
    }
    return route.fulfill({ json: settings });
  });
  // #2713: an uninstalled GitHub Copilot until the panel installs it; every provider read is recorded.
  let copilotMissing = false, copilotRun = { provider: 'copilot', status: 'idle', output: '' };
  const providerReads = [];
  const missingCopilot = route => copilotMissing && route.request().url().includes('provider=copilot');
  await page.route('**/api/assistant/provider-*', route => {
    if (route.request().method() === 'POST') copilotRun = { provider: 'copilot', action: 'install', status: 'running', startedAt: Date.now(), output: '' };
    return route.fulfill({ json: copilotRun });
  });
  await page.route('**/api/assistant/models*', async route => { refreshes++; providerReads.push(route.request().url());
    if (missingCopilot(route)) return route.fulfill({ status: 503, json: { error: 'GitHub Copilot is unavailable on the Host.' } });
    const copilot = route.request().url().includes('provider=copilot') || !route.request().url().includes('provider=') && settings.provider === 'copilot'; return route.fulfill({ json: { provider: copilot ? 'copilot' : 'codex', ...(copilot ? { copilot: copilotOptions } : { fullAccessAllowed: false }), models: copilot ? copilotModels : models, updatedAt: 1793590000000 } }); });
  await page.route('**/api/assistant/environment*', route => route.fulfill({ json: { cwd: 'C:\\Users\\example\\AppData\\Roaming\\litzio\\assistant', instructions: 'C:\\Users\\example\\AppData\\Roaming\\litzio\\assistant\\AGENTS.md', skills: [] } }));
  let diagnosticGate;
  await page.route('**/api/assistant/diagnostics*', async route => {
    await diagnosticGate;
    providerReads.push(route.request().url());
    if (missingCopilot(route)) return route.fulfill({ json: { provider: 'copilot', checkedAt: 1793590000000, path: null, version: null, connected: false, error: 'GitHub Copilot is unavailable on the Host.',
      ...(route.request().url().includes('summary=readiness') ? {} : { versionStatus: 'unknown', updateUnavailable: 'missing', installable: true }) } });
    return route.fulfill({ json: { provider: 'codex', checkedAt: 1793590000000, path: 'C:\\Codex\\codex.exe', version: 'codex-cli 0.166.0', connected: true,
      account: { type: 'chatgpt', email: 'example@example.invalid', planType: 'plus' }, rateLimits: [{ name: 'Codex', windows: [{ usedPercent: 28, windowDurationMins: 300, resetsAt: 1793600000 }, { usedPercent: 12, windowDurationMins: 10080, resetsAt: 1794000000 }] }], mcp: [{ name: 'docs', status: 'connected', authStatus: 'oAuth' }] } });
  });
  await page.route('**/api/assistant/conversations*', route => route.fulfill({ json: [] }));
  await page.reload();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: /^(Settings|설정)$/ }).click();
  await page.getByTestId('ui-language').selectOption('en'); await page.getByTestId('theme').selectOption('light');
  await closeSettingsDialog(page);
  await openPath(page, assistantFixture.document);
  // #1025: one shell integration case complements the Assistant separator check below.
  // Real drag/keyboard input catches edge direction, bounds and independent remembered widths.
  const sidebarResize = page.getByRole('separator', { name: 'Explorer width', exact: true });
  const documentResize = page.getByRole('separator', { name: 'Document panel width', exact: true });
  const drag = async (handle, delta) => {
    const box = await handle.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + delta, box.y + box.height / 2, { steps: 8 }); await page.mouse.up();
  };
  await drag(sidebarResize, 20);
  await expect(sidebarResize).toHaveAttribute('aria-valuenow', '260');
  await documentResize.focus(); await page.keyboard.press('ArrowLeft');
  await expect(documentResize).toHaveAttribute('aria-valuenow', '276');
  await drag(documentResize, -100);
  await expect(documentResize).toHaveAttribute('aria-valuenow', '280');
  await page.reload();
  await expect(sidebarResize).toHaveAttribute('aria-valuenow', '260');
  await expect(documentResize).toHaveAttribute('aria-valuenow', '280');
  await drag(sidebarResize, 650);
  await expect(sidebarResize).toHaveAttribute('aria-valuemax', '648');
  await expect(sidebarResize).toHaveAttribute('aria-valuenow', '648');

  // Swapping the docked neighbor changes the CSS and separator limit without a viewport resize.
  const assistantToggle = page.locator('.assistant-trigger');
  await assistantToggle.click();
  await expect(sidebarResize).toHaveAttribute('aria-valuemax', '536');
  await expect(sidebarResize).toHaveAttribute('aria-valuenow', '536');
  // The right panel used to cover the tab's file menu at this document width.
  await page.getByRole('button', { name: 'File actions', exact: true }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: 'Wide document', exact: true })).toBeVisible();
  const visibleTab = page.locator('.document-tab[data-selected=true]');
  expect(await visibleTab.evaluate(tab => {
    const list = tab.closest('.document-tabs').getBoundingClientRect();
    const name = tab.querySelector('.document-tab-file').getBoundingClientRect();
    const dirty = tab.querySelector('.document-tab-dirty').getBoundingClientRect();
    const close = tab.querySelector('.document-tab-close').getBoundingClientRect();
    return name.width > 0 && name.left >= list.left - 1 && name.right <= dirty.left + 1 && dirty.right <= close.left + 1 && close.right <= list.right + 1;
  }), 'The active filename and close button fit beside the document actions').toBe(true);
  await page.keyboard.press('Escape');
  await assistantToggle.click();
  await expect(sidebarResize).toHaveAttribute('aria-valuenow', '648');

  const outline = page.getByRole('button', { name: 'Outline', exact: true });
  await outline.click();
  await expect(sidebarResize).toHaveAttribute('aria-valuemax', '720');
  await drag(sidebarResize, 65);
  await sidebarResize.press('ArrowRight');
  await expect(sidebarResize).toHaveAttribute('aria-valuenow', '720');
  await page.setViewportSize({ width: 640, height: 900 });
  await page.getByRole('button',{name:'Expand Explorer',exact:true}).click();
  await expect(sidebarResize).toHaveAttribute('aria-valuemax', '200');
  await expect(sidebarResize).toHaveAttribute('aria-valuenow', '200');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(sidebarResize).toHaveAttribute('aria-valuenow', '720');
  await page.evaluate(prefix => { localStorage.removeItem(prefix + '.sidebarWidth'); localStorage.removeItem(prefix + '.document-panelWidth'); }, brand.storagePrefix);
  await page.reload();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const categories = page.getByRole('navigation', { name: /^(Settings categories|설정 분류)$/ });
  let releaseDiagnostics;
  diagnosticGate = new Promise(resolve => { releaseDiagnostics = resolve; });
  await categories.getByRole('button', { name: 'Assistant', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Assistant', exact: true }).last()).toBeVisible();
  try {
    await expect(page.getByRole('button', { name: 'Codex models', exact: true })).toBeEnabled();
    await expect(page.getByLabel('Model', { exact: true })).toBeEnabled();
  }
  finally { releaseDiagnostics(); diagnosticGate = undefined; }
  await expect(page.getByRole('button', { name: 'Codex models', exact: true }).locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " shared-row ")]')).toContainText('Available');
  // #2724: entering checks only the default provider; the others fold away and are not checked or marked until opened.
  const otherProviders = page.getByRole('button', { name: 'Connect another AI', exact: true });
  await expect(otherProviders).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Copilot models', exact: true })).toBeHidden();
  const readsAtEntry = providerReads.length;
  await otherProviders.click();
  const copilotRow = page.getByRole('button', { name: 'Copilot models', exact: true }).locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " shared-row ")]');
  await expect(copilotRow).toBeVisible();
  await expect(copilotRow).not.toContainText('Available');
  await page.getByRole('button', { name: 'Copilot models', exact: true }).hover();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toHaveText('You can finish installing and signing in inside the app.');
  expect(providerReads.slice(readsAtEntry)).toEqual([]);
  expect(providerReads.filter(url => !url.includes('provider=codex'))).toEqual([]);
  await otherProviders.click();
  const codexStatus = page.getByRole('button', { name: 'Codex models', exact: true })
    .locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " shared-row ")]').getByText('Available', { exact: true });
  await codexStatus.hover();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('Last checked');
  if (screenshots) await page.screenshot({
    path: 'tmp/1699-provider-settings-1440-light.png',
    mask: [page.locator('.activity-bar-status')],
    maskColor: await page.locator('.sidebar').evaluate(node => getComputedStyle(node).backgroundColor),
  });
  await page.getByRole('button', { name: 'Codex models', exact: true }).click();
  const modelDialog = page.getByRole('dialog', { name: 'Codex models', exact: true });
  await modelDialog.getByLabel('Search models', { exact: true }).fill('luna');
  await expect(modelDialog.getByText('GPT Luna', { exact: true })).toBeVisible();
  await expect(modelDialog.getByText('GPT Sol', { exact: true })).toHaveCount(0);
  await modelDialog.getByLabel('Search models', { exact: true }).fill('no-such-model');
  await expect(modelDialog.getByText('No matching models.', { exact: true })).toBeVisible();
  await modelDialog.getByLabel('Search models', { exact: true }).fill('');
  const beforeRefresh = refreshes;
  await modelDialog.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(modelDialog.getByRole('button', { name: 'Refresh', exact: true })).toBeEnabled();
  expect(refreshes).toBeGreaterThan(beforeRefresh);
  if (screenshots) await page.screenshot({ path: 'tmp/880-evidence/models-1440-light-en.png' });
  await page.keyboard.press('Escape');
  await expect(modelDialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Codex models', exact: true })).toBeFocused();
  await page.getByTestId('settings-dialog').getByRole('button', { name: 'Diagnostics', exact: true }).first().click();
  await expect(page.getByText('example@example.invalid · plus')).toBeVisible();
  // #3016: groups by nature, one line per MCP server, and no command, field or state value on the screen.
  const diagnostics = page.locator('.settings-content');
  await expect(diagnostics.getByRole('heading', { level: 2 })).toHaveText(['Codex diagnostics', 'Installation and connection', 'Account and usage', 'MCP servers']);
  const mcpServer = diagnostics.getByRole('region', { name: 'MCP servers', exact: true }).locator('dl');
  await expect(mcpServer).toHaveCount(1);
  await expect(mcpServer.locator('dt')).toHaveText('docs');
  await expect(mcpServer.locator('dd')).toHaveText('Connected');
  await mcpServer.getByText('Connected', { exact: true }).hover();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toHaveText('Authentication: OAuth');
  await expect(diagnostics).not.toContainText(/app-server|account\/|mcpServerStatus|oAuth|codex-cli/);
  if (screenshots) await page.screenshot({ path: 'tmp/880-evidence/diagnostics-1440-light-en.png' });
  await page.getByRole('button', { name: 'Back to Assistant', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'AI default language', exact: true })).toHaveValue('en');
  // Delayed storage is the regression input: ordinary edits stay usable and queue.
  let releaseWrite;
  writeGate = new Promise(resolve => { releaseWrite = resolve; });
  const beforeQueue = settingsWrites.length;
  await page.getByRole('combobox', { name: 'AI default language', exact: true }).selectOption('ja');
  await page.getByLabel('Model', { exact: true }).selectOption('gpt-6-luna');
  await expect(page.getByLabel('Reasoning effort', { exact: true })).toHaveValue('low');
  await expect(page.getByRole('button', { name: 'Codex models', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save Assistant settings', exact: true })).toHaveCount(0);
  expect(settingsWrites.length).toBe(beforeQueue + 1);
  failSave = true; // An older failed snapshot must not leave an error after the queued latest save succeeds.
  writeGate = undefined; releaseWrite();
  await expect.poll(() => settings.model).toBe('gpt-6-luna');
  expect(settings.responseLanguage).toBe('ja');
  await expect(page.getByRole('alert')).toHaveCount(0);
  failSave = true;
  await page.getByLabel('Permission mode', { exact: true }).selectOption('read-only');
  await expect(page.getByRole('alert')).toHaveText('Could not save Assistant settings.');
  expect(settings.permissionMode).toBe('opened-folders');
  failSave = false;
  await page.getByLabel('Permission mode', { exact: true }).selectOption('opened-folders');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByLabel('Model', { exact: true }).selectOption('gpt-6-luna');
  await expect(page.getByLabel('Reasoning effort', { exact: true })).toHaveValue('low');
  await expect(page.getByLabel('Reasoning effort', { exact: true }).locator('option')).toHaveText(['low']);
  await page.getByLabel('Model', { exact: true }).selectOption('gpt-6.1-sol');
  await page.getByLabel('Reasoning effort', { exact: true }).selectOption('high');
  await expect.poll(() => settings.reasoningEffort).toBe('high');
  const writesBeforeSwitch = settingsWrites.length;
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('settings-dialog')).toHaveCount(0);
  const readsBeforeReentry = providerReads.length;
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await categories.getByRole('button', { name: 'Assistant', exact: true }).click();
  await expect(page.getByLabel('Reasoning effort',{exact:true})).toHaveValue('high');
  expect(settingsWrites.length).toBe(writesBeforeSwitch);
  // Coming back takes the Host's last healthy check of the default provider; the Host answers it without a new check.
  await expect.poll(() => providerReads.slice(readsBeforeReentry).filter(url => url.includes('summary=readiness'))).toEqual([expect.stringContaining('cache=healthy')]);

  await expect.poll(() => settings.reasoningEffort).toBe('high');
  expect(settings).toEqual({ provider: 'codex', permissionMode: 'opened-folders', model: 'gpt-6.1-sol', reasoningEffort: 'high', responseLanguage: 'ja' });
  if (screenshots) await page.screenshot({ path: 'tmp/880-evidence/ai-1440-light-en.png' });
  await categories.getByRole('button', { name: 'Appearance & language', exact: true }).click();
  await page.getByTestId('ui-language').selectOption('ko'); await page.getByTestId('theme').selectOption('dark');
  await page.setViewportSize({ width: 640, height: 1000 });
  await categories.getByRole('button', { name: '비서', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Codex 모델', exact: true }).locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " shared-row ")]')).toContainText('사용 가능');
  await expect(page.getByLabel('모델', { exact: true })).toHaveValue('gpt-6.1-sol');
  await expect(page.getByLabel('추론 강도', { exact: true })).toHaveValue('high');
  await expect(page.getByLabel('추론 강도', { exact: true }).locator('option')).toHaveText(['보통', '높음']);
  expect(await page.locator('.settings-content').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  if (screenshots) await page.screenshot({ path: 'tmp/880-evidence/ai-640-dark-ko.png' });
  await page.getByRole('button', { name: 'Codex 모델', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Codex 모델', exact: true })).toBeVisible();
  expect(await page.getByRole('dialog', { name: 'Codex 모델', exact: true }).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  if (screenshots) await page.screenshot({ path: 'tmp/880-evidence/models-640-dark-ko.png' });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Codex 모델', exact: true })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Codex 모델', exact: true })).toBeFocused();
  await page.getByTestId('settings-dialog').getByRole('button', { name: '진단', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Codex 진단', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'MCP 서버', exact: true }).locator('dl')).toHaveText('docs연결됨');
  expect(await page.locator('.settings-content').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  if (screenshots) await page.screenshot({ path: 'tmp/880-evidence/diagnostics-640-dark-ko.png' });
  await page.getByRole('button', { name: '돌아가기: 비서', exact: true }).click();
  const defaultProvider = page.getByLabel('기본 AI 공급자', { exact: true });
  // A provider that cannot list models opens its diagnostics instead of becoming the default.
  copilotMissing = true;
  await defaultProvider.selectOption('copilot');
  await expect(page.getByRole('heading', { name: 'Copilot 진단', exact: true })).toBeVisible();
  await expect(page.getByTestId('assistant-cli-install')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(settings.provider).toBe('codex');
  await page.getByRole('button', { name: '돌아가기: 비서', exact: true }).click();
  await expect(defaultProvider.locator('option').first()).toHaveText('미지정');
  await expect(defaultProvider.locator('option')).toHaveText(['미지정', 'GitHub Copilot', 'Codex', 'Ollama']);
  await defaultProvider.selectOption('');
  await expect.poll(() => settings.provider).toBe('');
  expect([settings.model, settings.reasoningEffort]).toEqual(['', '']);
  // #2724: with no default only the question shows. Nothing is checked before a choice, and 미지정 is not saved over again.
  const question = page.getByRole('heading', { name: '어떤 AI를 사용할까요?', exact: true });
  await expect(question).toBeVisible();
  await expect(page.getByLabel('모델', { exact: true })).toHaveCount(0);
  const readsAtQuestion = providerReads.length, writesAtQuestion = settingsWrites.length;
  const select = name => page.getByRole('button', { name: `${name} 선택`, exact: true });
  // Evidence only: the same state at the owner's widths and both themes, then back to 640 dark.
  const shots = async name => {
    if (!screenshots) return;
    for (const [width, height, theme] of [[1440, 1000, 'light'], [1440, 1000, 'dark'], [1920, 1080, 'light']]) {
      await page.setViewportSize({ width, height }); await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      await page.mouse.move(0, 0); await page.screenshot({ path: `tmp/2724/${name}-${width}-${theme}-ko.png` });
    }
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await page.setViewportSize({ width: 640, height: 1000 });
  };
  await expect(select('GitHub Copilot')).toBeVisible();
  expect(await page.locator('.settings-content').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  if (screenshots) await page.screenshot({ path: 'tmp/2724/choose-640-dark-ko.png' });
  await shots('choose');
  expect(providerReads.slice(readsAtQuestion)).toEqual([]);
  // Only the chosen provider is checked; its next step continues under its row.
  await select('GitHub Copilot').focus();
  await page.keyboard.press('Enter');
  const step = page.getByTestId('assistant-first-setup-step');
  await expect(step).toContainText('설치 필요');
  await expect(step.getByTestId('assistant-cli-install')).toBeVisible();
  await expect(step).not.toContainText('GitHub Copilot');
  await expect(step).toBeFocused();
  expect(providerReads.slice(readsAtQuestion).filter(url => !url.includes('provider=copilot'))).toEqual([]);
  expect(providerReads.slice(readsAtQuestion).length).toBeGreaterThan(0);
  if (screenshots) await page.screenshot({ path: 'tmp/2724/install-640-dark-ko.png' });
  await shots('install');
  // Leaving before it is ready saves nothing; coming back asks again.
  await closeSettingsDialog(page);
  await page.getByRole('button', { name: '설정', exact: true }).click();
  await categories.getByRole('button', { name: '비서', exact: true }).click();
  await expect(question).toBeVisible();
  await expect(step).toHaveCount(0);
  expect(settingsWrites.length).toBe(writesAtQuestion);
  // A later choice makes the earlier reply stale: only the last chosen provider is saved, with its first model.
  copilotMissing = false;
  let releaseChoice;
  diagnosticGate = new Promise(resolve => { releaseChoice = resolve; });
  await select('GitHub Copilot').click();
  await expect(step).toContainText('확인 중');
  await select('Codex').click();
  releaseChoice(); diagnosticGate = undefined;
  await expect.poll(() => settings.provider).toBe('codex');
  expect(settingsWrites.slice(writesAtQuestion).map(write => write.provider)).toEqual(['codex']);
  expect(settings).toEqual({ provider: 'codex', permissionMode: 'opened-folders', model: 'gpt-6.1-sol', reasoningEffort: 'medium', responseLanguage: 'ja' });
  // The question gives way to the usual screen, with focus on the new default's line.
  await expect(page.getByRole('button', { name: 'Codex 모델', exact: true })).toBeFocused();
  await expect(question).toHaveCount(0);
  if (screenshots) await page.screenshot({ path: 'tmp/2724/default-640-dark-ko.png' });
  await shots('default');
  if (screenshots) {
    await page.getByRole('button', { name: '다른 AI 연결', exact: true }).click();
    await shots('others-open');
    await page.getByRole('button', { name: '다른 AI 연결', exact: true }).click();
    await page.getByRole('button', { name: 'Codex 모델', exact: true }).focus();
  }
  await expect(page.getByRole('button', { name: 'Codex 모델', exact: true })).toBeFocused();
  // A default saved elsewhere while checking is kept.
  await defaultProvider.selectOption('');
  await expect(question).toBeVisible();
  diagnosticGate = new Promise(resolve => { releaseChoice = resolve; });
  await select('Codex').click();
  const writesBeforeOther = settingsWrites.length;
  settings = { ...settings, provider: 'copilot', model: 'auto', reasoningEffort: 'medium' };
  releaseChoice(); diagnosticGate = undefined;
  await expect(defaultProvider).toHaveValue('copilot');
  expect(settingsWrites.length).toBe(writesBeforeOther);
  expect(settings.provider).toBe('copilot');
  // A failed save stays on the question, says so, and the same choice can be tried again.
  await defaultProvider.selectOption('');
  await expect(question).toBeVisible();
  failSave = true;
  await select('Codex').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('비서 설정을 저장하지 못했습니다.');
  await expect(question).toBeVisible();
  await expect(select('Codex')).toBeFocused();
  expect(settings.provider).toBe('');
  await page.keyboard.press('Enter');
  await expect.poll(() => settings.provider).toBe('codex');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await defaultProvider.selectOption('');
  await expect.poll(() => settings.provider).toBe('');
  await closeSettingsDialog(page);
  const beforeOpen = refreshes;
  await assistantToggle.click();
  const choose = page.getByText('공급자를 선택하세요', { exact: true });
  await expect(choose).toBeVisible();
  await page.locator('.assistant-panel textarea').fill('질문');
  await expect(page.getByRole('button', { name: '메시지 보내기' })).toBeDisabled();
  await expect(page.locator('.assistant-provider-status')).toHaveCount(0);
  expect(refreshes).toBe(beforeOpen);
  // #2713: the panel keeps a provider that is not ready, shows its next step and reads no other provider.
  const panel = page.getByTestId('assistant-panel'), setupLine = panel.locator('.assistant-provider-status');
  const composer = modelMenu(panel);
  const usesProvider = name => expect(composer.button).toHaveAccessibleDescription(new RegExp('^' + name + '( · |$)'));
  copilotMissing = true;
  const readsBeforeChoice = providerReads.length;
  await choose.click();
  // #2724: the same order and descriptions as Settings' question.
  await expect(composer.group('AI 공급자').getByRole('menuitemradio')).toHaveText(['GitHub Copilot', 'Codex', 'Ollama']);
  await expect(composer.option('AI 공급자', 'GitHub Copilot')).toHaveAccessibleDescription('GitHub 계정으로 사용합니다.');
  await expect(composer.option('AI 공급자', 'Codex')).toHaveAccessibleDescription('ChatGPT 계정으로 사용합니다.');
  await expect(composer.option('AI 공급자', 'Ollama')).toHaveAccessibleDescription('Ollama에 받아 둔 모델을 사용합니다. 고급 사용자용입니다.');
  await composer.option('AI 공급자', 'GitHub Copilot').click();
  await composer.close();
  await expect(composer.name).toHaveText('GitHub Copilot');
  await expect(setupLine).toContainText('GitHub Copilot');
  await expect(setupLine).toContainText('설치 필요');
  await expect(setupLine.getByTestId('assistant-cli-install')).toBeVisible();
  await expect(page.getByRole('button', { name: '메시지 보내기' })).toBeDisabled();
  // Without a usable provider the menu offers no model.
  await composer.open();
  await expect(composer.group('모델')).toHaveCount(0);
  await composer.close();
  if (screenshots) { await page.mouse.move(0, 0); await page.screenshot({ path: 'tmp/2724/panel-install-640-dark-ko.png' }); }
  // Its diagnostics open directly, without the Settings check of every provider.
  await setupLine.getByRole('button', { name: '진단', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Copilot 진단', exact: true })).toBeVisible();
  await closeSettingsDialog(page);
  expect(providerReads.slice(readsBeforeChoice).filter(url => !url.includes('provider=copilot'))).toEqual([]);
  // The draft's own permission is not the default's and the first default does not reset it.
  const permission = panel.getByRole('button', { name: '권한 모드 설정' });
  await expect(permission).toHaveText('즐겨찾기 폴더만');
  await permission.click();
  await page.getByRole('menuitem', { name: '읽기 전용' }).click();
  const reread = page.waitForResponse(response => response.url().includes('/api/assistant/settings') && response.request().method() === 'GET');
  await setupLine.getByTestId('assistant-cli-install').click();
  await expect(setupLine.getByTestId('assistant-cli-install')).toHaveText('설치 중…', { useInnerText: true });
  await expect(setupLine.getByTestId('assistant-cli-install')).toHaveAccessibleName('설치 중…');
  copilotMissing = false;
  copilotRun = { ...copilotRun, status: 'succeeded', finishedAt: Date.now(), exitCode: 0 };
  // Ready again: only that provider is read again, it becomes the default by itself, the draft stays and nothing is sent.
  await expect.poll(() => settings.provider).toBe('copilot');
  expect(settings.model).toBe('auto');
  expect(settings.permissionMode).toBe('opened-folders');
  await expect(setupLine).toHaveCount(0);
  await expect(composer.name).toHaveText('Auto');
  await expect(page.locator('.assistant-panel textarea')).toHaveValue('질문');
  await expect(page.getByRole('button', { name: '메시지 보내기' })).toBeEnabled();
  expect(providerReads.slice(readsBeforeChoice).filter(url => !url.includes('provider=copilot'))).toEqual([]);
  await reread;
  await expect(permission).toHaveText('읽기 전용');
  await usesProvider('GitHub Copilot');
  if (screenshots) { await page.mouse.move(0, 0); await page.screenshot({ path: 'tmp/2724/panel-saved-640-dark-ko.png' }); }
  // #2724: clearing the default in Settings does not save the panel's provider again, then the first setup sets it back.
  const clearDefault = async when => {
    const writes = settingsWrites.length;
    // Wide enough that the panel sits beside the window's controls instead of over them.
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole('button', { name: '설정', exact: true }).click();
    await categories.getByRole('button', { name: '비서', exact: true }).click();
    await expect(defaultProvider).toHaveValue('copilot');
    const reread = page.waitForResponse(response => response.url().includes('/api/assistant/settings') && response.request().method() === 'GET');
    await defaultProvider.selectOption('');
    await reread;
    await closeSettingsDialog(page);
    expect(settings.provider, when).toBe('');
    // Copilot chosen in the first setup is the next write: a panel save after the reread would come before or beside it.
    await page.getByRole('button', { name: '설정', exact: true }).click();
    await categories.getByRole('button', { name: '비서', exact: true }).click();
    await select('GitHub Copilot').click();
    await expect.poll(() => settings.provider).toBe('copilot');
    expect(settingsWrites.slice(writes).map(value => value.provider), when).toEqual(['', 'copilot']);
    await closeSettingsDialog(page);
    await page.setViewportSize({ width: 640, height: 1000 });
  };
  await clearDefault('after the panel saved its provider');
  // Once there is a default, another provider chosen in a conversation does not change it.
  const writesAfterDefault = settingsWrites.length;
  await composer.choose('AI 공급자', 'Codex');
  await usesProvider('Codex');
  await expect(page.getByRole('button', { name: '메시지 보내기' })).toBeEnabled();
  expect(settingsWrites.length).toBe(writesAfterDefault);
  expect(settings.provider).toBe('copilot');
  await clearDefault('with a provider chosen while a default existed');
  await usesProvider('Codex');
  // A failed first save from the panel is tried again by choosing the same provider again.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: '설정', exact: true }).click();
  await categories.getByRole('button', { name: '비서', exact: true }).click();
  const unset = page.waitForResponse(response => response.url().includes('/api/assistant/settings') && response.request().method() === 'GET');
  await defaultProvider.selectOption('');
  await unset;
  await closeSettingsDialog(page);
  failSave = true;
  await composer.choose('AI 공급자', 'Codex');
  await expect(page.getByText('Fixture save failure', { exact: true })).toBeVisible();
  expect(settings.provider).toBe('');
  await composer.choose('AI 공급자', 'Codex');
  await expect.poll(() => settings.provider).toBe('codex');
  await expect(page.getByText('Fixture save failure', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '설정', exact: true }).click();
  await categories.getByRole('button', { name: '비서', exact: true }).click();
  await defaultProvider.selectOption('copilot');
  await expect.poll(() => settings.provider).toBe('copilot');
  await closeSettingsDialog(page);
  await page.setViewportSize({ width: 640, height: 1000 });
  await page.getByRole('button', { name: '새 대화', exact: true }).click();
  await usesProvider('GitHub Copilot');
  await expect(permission).toHaveText('즐겨찾기 폴더만');
  // A model chosen here is the draft's own: a new default provider in settings leaves the draft on it.
  await expect(composer.name).toHaveText('Auto');
  await composer.choose('모델', 'Copilot fixture model');
  await expect(composer.name).toHaveText('Copilot fixture model');
  await page.locator('.assistant-panel textarea').fill('직접 고른 모델');
  // Wide enough that the panel sits beside the window's controls instead of over them.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: '설정', exact: true }).click();
  await categories.getByRole('button', { name: '비서', exact: true }).click();
  const changedDefault = page.waitForResponse(response => response.url().includes('/api/assistant/settings') && response.request().method() === 'GET');
  await defaultProvider.selectOption('codex');
  await expect.poll(() => settings.provider).toBe('codex');
  await changedDefault;
  await closeSettingsDialog(page);
  await usesProvider('GitHub Copilot');
  await expect(composer.name).toHaveText('Copilot fixture model');
  await expect(page.locator('.assistant-panel textarea')).toHaveValue('직접 고른 모델');
  await page.getByRole('button', { name: '새 대화', exact: true }).click();
  await usesProvider('Codex');
  await page.evaluate(prefix => {
    localStorage.removeItem(prefix + '.uiLanguage');
    localStorage.removeItem(prefix + '.theme');
  }, brand.storagePrefix);
}
