async (page, { activeDocument, brand, expect, fileActionsRoot, openFolderPicker, recoveryRecords, screenshots, showNotifications, waitForActivePath }) => {
  const separator = fileActionsRoot.includes('\\') ? '\\' : '/';
  const root = [fileActionsRoot, '이동 시험'].join(separator);
  const original = [root, '원본', '안내.md'].join(separator);
  const moved = [root, '대상', '안내.md'].join(separator);
  const row = name => page.getByRole('treeitem', { name, exact: true });
  await openFolderPicker(page);
  await page.getByTestId('folder-path').fill(root);
  await page.getByTestId('folder-open').click();
  await row('원본').click();
  await row('안내.md').click();
  await waitForActivePath(page, original);
  if (screenshots) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(prefix => {
      localStorage.setItem(prefix + '.uiLanguage', 'ko');
      localStorage.setItem(prefix + '.theme', 'light');
    }, brand.storagePrefix);
    await page.reload();
    await waitForActivePath(page, original);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
    if (!(await row('안내.md').isVisible())) await row('원본').click();
  }
  const work = ' 이동할 미저장 편집.';
  const paragraph = activeDocument(page).locator('.document-editor p').first();
  await paragraph.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(work);
  const tab = page.getByRole('tab', { name: /안내\.md/ });
  const tabId = await tab.getAttribute('id');
  await expect.poll(async () => (await recoveryRecords(page)).some(record => record.path === original)).toBe(true);

  const drag = async (target, theme) => {
    const source = row('안내.md');
    await expect(source).toBeVisible();
    const start = await source.boundingBox(), end = await target.boundingBox();
    const x = start.x + start.width / 2, y = start.y + start.height / 2;
    const dx = end.x + end.width / 2, dy = end.y + end.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    try {
      await page.mouse.move(x, y + 12, { steps: 4 });
      await page.mouse.move(dx, dy, { steps: 10 });
      await page.mouse.move(dx + 1, dy);
      await expect(target).toHaveAttribute('data-file-drop', 'true');
      if (theme) await page.screenshot({ path: `tmp/file-move-evidence/drag-1440-ko-${theme}.png` });
    } finally { await page.mouse.up(); }
    await expect(target).not.toHaveAttribute('data-file-drop', 'true');
  };

  const assertMoved = async theme => {
    await drag(row('대상'), theme);
    await waitForActivePath(page, moved);
    await expect(tab).toHaveAttribute('id', tabId);
    await expect(paragraph).toContainText(work);
    await expect(row('안내.md')).toHaveAttribute('data-path', moved);
    await expect.poll(async () => {
      const records = await recoveryRecords(page);
      return records.some(record => record.path === moved) && !records.some(record => record.path === original);
    }).toBe(true);
    await showNotifications(page);
    await expect(page.getByTestId('notice')).toContainText(screenshots ? '안내.md 파일을 옮겼습니다' : 'Moved 안내.md.');
    if (theme) {
      await page.mouse.move(0, 0);
      await page.screenshot({ path: `tmp/file-move-evidence/result-1440-ko-${theme}.png` });
    }
  };
  await assertMoved(screenshots ? 'light' : undefined);
  if (screenshots) {
    await page.keyboard.press('Escape');
    await drag(row('원본'));
    await waitForActivePath(page, original);
    await page.getByRole('button', { name: /^색상 모드:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await assertMoved('dark');
  }
  await page.keyboard.press('Escape');
  await page.getByTestId('save').click();
  await expect(page.locator('[data-testid="status"][data-operation="saved"]')).toBeAttached();
  const origin = page.url().split('/').slice(0, 3).join('/');
  const source = await page.request.get(`${origin}/api/document?path=${encodeURIComponent(moved)}`, { headers: { Connection: 'close' } });
  expect((await source.json()).source).toContain(work.trim());
}
