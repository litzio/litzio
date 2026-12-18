async (page, { expect, brand, screenshots, assistantFixture }) => {
  const settings = { provider: 'codex', permissionMode: 'full-access', model: 'gpt-6-luna', reasoningEffort: 'low' };
  await page.route('**/api/assistant/settings*', r => r.fulfill({ json: settings }));
  await page.route('**/api/assistant/models*', r => r.fulfill({ json: { provider: 'codex', models: [{ ...settings, displayName: 'Luna', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] }] } }));
  await page.route('**/api/assistant/diagnostics*', r => r.fulfill({ json: { connected: true, account: {} } }));
  await page.route('**/api/assistant/conversations*', r => r.fulfill({ json: [] }));
  const place = { kind: 'root', name: '자료', path: assistantFixture.document.replace(/[\\/]document\.md$/, '') };
  await page.route('**/api/folder-places', r => r.fulfill({ json: { places: [place] } }));
  const lookups = [];
  page.on('request', request => {
    if (request.url().includes('/api/folder-browse?')) lookups.push(request.url());
  });
  await page.evaluate(prefix => localStorage.setItem(prefix + '.uiLanguage', 'ko'), brand.storagePrefix);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await page.locator('.title-actions .assistant-trigger').click();
  const panel = page.getByTestId('assistant-panel');
  const mode = panel.getByRole('button', { name: '권한 모드 설정' });
  const add = panel.getByRole('button', { name: '파일 추가' });
  await expect(mode).toHaveText('전체 접근');
  await expect(panel).toContainText('열린 폴더 0개');
  if (screenshots) for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    await page.screenshot({ path: 'tmp/attachments-' + theme + '.png', style: '.activity-bar-status { visibility: hidden; }' });
  }
  await expect(add).toBeEnabled();
  await add.click();
  const picker = page.getByRole('dialog', { name: '파일 추가' });
  await picker.getByRole('region', { name: '시작 위치' }).getByRole('button', { name: '자료' }).click();
  const option = picker.getByRole('option', { name: 'document.md', exact: true });
  await expect(option).toBeVisible();
  const before = lookups.length;
  await option.dblclick();
  await expect(panel.locator('.assistant-composer .assistant-reference')).toHaveText('document.md');
  expect(lookups.length).toBeGreaterThan(before);
  expect(lookups.at(-1)).toContain('files=all');
  await expect(picker).toHaveCount(0);
  await mode.click();
  await page.getByRole('menuitem', { name: '읽기 전용' }).click();
  await expect(add).toBeDisabled();
}
