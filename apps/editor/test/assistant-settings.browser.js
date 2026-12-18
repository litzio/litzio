async (page, { closeSettingsDialog, expect, openPath, assistantFixture, screenshots, brand }) => {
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
  await page.route('**/api/assistant/models*', async route => { refreshes++; const copilot = route.request().url().includes('provider=copilot') || !route.request().url().includes('provider=') && settings.provider === 'copilot'; return route.fulfill({ json: { provider: copilot ? 'copilot' : 'codex', ...(copilot ? { copilot: copilotOptions } : { fullAccessAllowed: false }), models: copilot ? copilotModels : models, updatedAt: 1793590000000 } }); });
  await page.route('**/api/assistant/environment*', route => route.fulfill({ json: { cwd: 'C:\\Users\\example\\AppData\\Roaming\\litzio\\assistant', instructions: 'C:\\Users\\example\\AppData\\Roaming\\litzio\\assistant\\AGENTS.md', skills: [] } }));
  let diagnosticGate;
  await page.route('**/api/assistant/diagnostics*', async route => {
    await diagnosticGate;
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
  await expect(page.getByRole('button', { name: 'Copilot models', exact: true }).locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " shared-row ")]')).toContainText('Available');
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
  await expect(page.getByText('docs · Connected · OAuth', { exact: true })).toBeVisible();
  const mcpDetails = page.getByText('docs · Connected · OAuth', {exact:true}).locator('..').locator('details');
  await expect(mcpDetails.locator('code')).not.toBeVisible();
  await mcpDetails.locator('summary').click();
  await expect(mcpDetails.locator('code')).toHaveText('connected · oAuth');
  await mcpDetails.locator('summary').click();
  if (screenshots) await page.screenshot({ path: 'tmp/880-evidence/diagnostics-1440-light-en.png' });
  await page.getByRole('button', { name: '← Assistant', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'AI default language', exact: true })).toHaveValue('en');
  // Delayed storage is the regression input: ordinary edits stay usable and queue.
  let releaseWrite;
  writeGate = new Promise(resolve => { releaseWrite = resolve; });
  const beforeQueue = settingsWrites.length;
  await page.getByRole('combobox', { name: 'AI default language', exact: true }).selectOption('ja');
  await page.getByLabel('Model', { exact: true }).selectOption('gpt-6-luna');
  await expect(page.getByLabel('Reasoning effort', { exact: true })).toHaveValue('low');
  await expect(page.getByRole('button', { name: 'Copilot models', exact: true })).toBeVisible();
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
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await categories.getByRole('button', { name: 'Assistant', exact: true }).click();
  await expect(page.getByLabel('Reasoning effort',{exact:true})).toHaveValue('high');
  expect(settingsWrites.length).toBe(writesBeforeSwitch);

  await expect.poll(() => settings.reasoningEffort).toBe('high');
  expect(settings).toEqual({ provider: 'codex', permissionMode: 'opened-folders', model: 'gpt-6.1-sol', reasoningEffort: 'high', responseLanguage: 'ja' });
  if (screenshots) await page.screenshot({ path: 'tmp/880-evidence/ai-1440-light-en.png' });
  await categories.getByRole('button', { name: 'Appearance & language', exact: true }).click();
  await page.getByTestId('ui-language').selectOption('ko'); await page.getByTestId('theme').selectOption('dark');
  await page.setViewportSize({ width: 640, height: 1000 });
  await categories.getByRole('button', { name: '비서', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Codex 모델', exact: true }).locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " shared-row ")]')).toContainText('사용 가능');
  await expect(page.getByRole('button', { name: 'Copilot 모델', exact: true }).locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " shared-row ")]')).toContainText('사용 가능');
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
  await expect(page.getByText('docs · 연결됨 · OAuth', { exact: true })).toBeVisible();
  expect(await page.locator('.settings-content').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  if (screenshots) await page.screenshot({ path: 'tmp/880-evidence/diagnostics-640-dark-ko.png' });
  await page.getByRole('button', { name: '← 비서', exact: true }).click();
  const defaultProvider = page.getByLabel('기본 AI 공급자', { exact: true });
  await expect(defaultProvider.locator('option').first()).toHaveText('미지정');
  await defaultProvider.selectOption('');
  await expect.poll(() => settings.provider).toBe('');
  expect([settings.model, settings.reasoningEffort]).toEqual(['', '']);
  await expect(page.getByLabel('모델', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('추론 강도', { exact: true })).toHaveCount(0);
  await closeSettingsDialog(page);
  const beforeOpen = refreshes;
  await assistantToggle.click();
  const choose = page.getByText('공급자를 선택하세요', { exact: true });
  await expect(choose).toBeVisible();
  await page.locator('.assistant-panel textarea').fill('질문');
  await expect(page.getByRole('button', { name: '메시지 보내기' })).toBeDisabled();
  await expect(page.locator('.assistant-provider-status')).toHaveCount(0);
  expect(refreshes).toBe(beforeOpen);
  await choose.click();
  await page.getByRole('menuitem', { name: 'GitHub Copilot' }).click();
  await expect(page.getByRole('button', { name: '메시지 보내기' })).toBeEnabled();
  await page.getByRole('button', { name: '새 대화', exact: true }).click();
  await expect(choose).toBeVisible();
  expect(settings.provider).toBe('');
  await page.evaluate(prefix => {
    localStorage.removeItem(prefix + '.uiLanguage');
    localStorage.removeItem(prefix + '.theme');
  }, brand.storagePrefix);
}
