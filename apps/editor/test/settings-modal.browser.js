async (page, { expect, screenshots }) => {
  const settings = page.getByTestId('settings-dialog');
  const opener = page.getByRole('button', { name: 'Settings', exact: true });
  const close = settings.locator('[data-slot="dialog-close"]');
  const tabState = () => page.locator('.document-tab-row [role="tab"]').evaluateAll(tabs =>
    tabs.map(tab => ({ id: tab.id, selected: tab.getAttribute('aria-selected') })));
  const originalTabs = await tabState();
  expect(originalTabs.some(tab => tab.selected === 'true')).toBe(true);

  await opener.click();
  await expect(settings).toHaveAccessibleName('Settings');
  await expect(settings.getByRole('button', { name: 'Appearance & language' })).toBeFocused();
  expect(await settings.locator('.settings-navigation').evaluate(nav => nav.scrollWidth - nav.clientWidth)).toBe(0);
  expect(await tabState()).toEqual(originalTabs);
  await page.keyboard.press('Shift+Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(settings.getByRole('button', { name: 'Appearance & language' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(await tabState()).toEqual(originalTabs);

  const editor = page.locator('[data-document-tab][data-active="true"] .tiptap');
  await editor.click();
  const command = page.getByRole('dialog', { name: 'Command center' });
  for (const [name, category] of [['Settings', 'Appearance & language'], ['Manage highlight sets', 'Highlight sets']]) {
    await page.keyboard.press('Control+Slash');
    await command.getByRole('combobox').fill('> ' + name);
    await command.getByRole('option', { name, exact: true }).click();
    await expect(settings.getByRole('button', { name: category, exact: true })).toBeFocused();
    expect(await tabState()).toEqual(originalTabs);
    await page.keyboard.press('Escape');
    await expect(settings).toHaveCount(0);
    await expect(editor).toBeFocused();
    expect(await tabState()).toEqual(originalTabs);
  }

  await opener.click();
  await expect(settings).toBeVisible();
  await page.reload();
  await expect(editor).toBeVisible();
  await expect(opener).toBeEnabled();
  await expect(settings).toHaveCount(0);
  expect(await tabState()).toEqual(originalTabs);

  // Create a real local recovery record so the destructive action is reachable.
  await editor.click();
  await page.keyboard.type('Settings verification. ');
  await opener.click();
  // Let Settings take initial focus before the nested dialog tests its own focus return.
  await expect(settings.getByRole('button', { name: 'Appearance & language' })).toBeFocused();
  const recovery = settings.getByRole('button', { name: 'Saving & recovery', exact: true });
  await recovery.click();
  const clear = settings.getByRole('button', { name: 'Clear all recovery records…', exact: true });
  await clear.click();
  const confirm = page.getByRole('dialog', { name: 'Delete all recovery records?', exact: true });
  await expect(confirm).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirm).toHaveCount(0);
  await expect(clear).toBeFocused();
  await expect(settings).toBeVisible();
  await page.mouse.click(2, 2);
  await expect(settings).toHaveCount(0);
  await expect(opener).toBeFocused();

  await page.setViewportSize({ width: 640, height: 720 });
  await opener.click();
  await expect(settings).toBeVisible();
  const bounds = await settings.boundingBox();
  expect(bounds.x).toBeGreaterThan(0);
  expect(bounds.x + bounds.width).toBeLessThan(640);
  expect(bounds.width).toBeGreaterThan(580);
  await recovery.click();
  await expect(clear).toBeInViewport();
  await close.click();
  await expect(settings).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect((await tabState()).map(tab => tab.id)).toEqual(originalTabs.map(tab => tab.id));

  if (!screenshots) return;
  await opener.click();
  await settings.getByTestId('ui-language').selectOption('ko');
  const capture = async (name, width, height) => {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `tmp/settings-modal-2410/${name}.png`, animations: 'disabled' });
  };
  const theme = settings.getByTestId('theme');
  await theme.selectOption('light');
  await capture('ko-1440-light', 1440, 900);
  await theme.selectOption('dark');
  await capture('ko-1440-dark', 1440, 900);
  await capture('ko-640-dark', 640, 720);
  await theme.selectOption('light');
  await capture('ko-640-light', 640, 720);
  await capture('ko-1920-light', 1920, 1080);
  await settings.getByRole('button', { name: '저장·복구', exact: true }).click();
  await settings.getByRole('button', { name: '모든 복구 기록 지우기…', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '모든 복구 기록을 삭제할까요?', exact: true })).toBeVisible();
  await capture('ko-1440-confirm', 1440, 900);
}
