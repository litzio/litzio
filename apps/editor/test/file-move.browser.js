async (page, { activeDocument, brand, expect, fileActionsRoot, openFolderPicker, recoveryRecords, screenshots, showNotifications, waitForActivePath }) => {
  const separator = fileActionsRoot.includes('\\') ? '\\' : '/';
  const root = [fileActionsRoot, '이동 시험'].join(separator);
  const original = [root, '원본', '안내.md'].join(separator);
  const moved = [root, '대상', '안내.md'].join(separator);
  const origin = page.url().split('/').slice(0, 3).join('/');
  const read = path => page.request.get(`${origin}/api/document?path=${encodeURIComponent(path)}`, { headers: { Connection: 'close' } });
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
  const work = ' 이동 전에 저장할 편집.';
  const paragraph = activeDocument(page).locator('.document-editor p').first();
  const figure = activeDocument(page).getByTestId('figure-image');
  await paragraph.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(work);
  const tab = page.getByRole('tab', { name: /안내\.md/ });
  const tabId = await tab.getAttribute('id');
  await expect.poll(async () => (await recoveryRecords(page)).some(record => record.path === original)).toBe(true);

  const drag = async (target, theme, source = row('안내.md')) => {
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
    await expect.poll(() => page.evaluate(paths => JSON.parse(localStorage.getItem("litzio.recentDocuments.v1") ?? "[]")
      .map(entry => entry.path).filter(path => paths.includes(path)), [original, moved])).toEqual([moved]);
    await expect(tab).toHaveAttribute('id', tabId);
    await expect(paragraph).toContainText(work);
    await expect(row('안내.md')).toHaveAttribute('data-path', moved);
    await expect.poll(() => figure.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
    await showNotifications(page);
    await expect(page.getByTestId('notice')).toContainText(screenshots ? '안내.md 파일을 옮겼습니다' : 'Moved 안내.md.');
    await expect(page.getByTestId('notice')).toContainText(screenshots ? '문서 1개를 갱신했습니다.' : 'Updated documents: 1.');
    if (theme) {
      await page.mouse.move(0, 0);
      await page.screenshot({ path: `tmp/file-move-evidence/result-1440-ko-${theme}.png` });
    }
  };
  const refusal = page.waitForResponse(response => response.url().endsWith('/api/file') && response.request().method() === 'PATCH');
  await drag(row('대상'));
  expect((await refusal).status()).toBe(400);
  const error = page.getByTestId('error');
  await expect(error).toContainText(screenshots ? '문서를 저장한 뒤 옮기세요.' : 'Save the document before moving it.');
  await waitForActivePath(page, original);
  await expect(tab).toHaveAttribute('id', tabId);
  await expect(paragraph).toContainText(work);
  const beforeSave = await read(original);
  expect((await beforeSave.json()).source).not.toContain(work.trim());
  await expect.poll(async () => (await recoveryRecords(page)).some(record => record.path === original)).toBe(true);
  await page.getByRole('button', { name: screenshots ? '오류 닫기' : 'Dismiss error', exact: true }).click();
  await expect(error).toBeHidden();
  await page.getByTestId('save').click();
  await expect(page.locator('[data-testid="status"][data-operation="saved"]')).toBeAttached();
  await assertMoved(screenshots ? 'light' : undefined);
  if (screenshots) {
    await page.keyboard.press('Escape');
    await drag(row('원본'));
    await waitForActivePath(page, original);
    await page.getByRole('button', { name: /^색상 모드:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await assertMoved('dark');
  }
  const source = (await (await read(moved)).json()).source;
  expect(source).toContain(work.trim());
  expect(source).toContain('../원본/그림.svg');

  await page.keyboard.press('Escape');
  const other = [fileActionsRoot, 'nested'].join(separator);
  await openFolderPicker(page, screenshots ? 'ko' : 'en');
  await page.getByTestId('folder-path').fill(other);
  await page.getByTestId('folder-open').click();
  const header = page.locator('.sidebar-folder-header').filter({ hasText: 'nested' });
  await expect(header).toBeVisible();
  // A lost reply must not relocate the tab or replay the operation.
  let attempts = 0;
  const interrupted = route => { attempts++; return route.fulfill({ status: 200, body: '{' }); };
  await page.route('**/api/file', interrupted);
  try {
    await drag(header);
    await expect(error).toContainText(screenshots ? '파일 이동 응답이 끊겼습니다' : 'The move response was interrupted');
    await waitForActivePath(page, moved);
    expect(attempts).toBe(1);
  } finally { await page.unroute('**/api/file', interrupted); }
  await page.getByRole('button', { name: screenshots ? '오류 닫기' : 'Dismiss error', exact: true }).click();
  if (!(await row('그림.svg').isVisible())) await row('원본').click();
  // #2662: an image move shows the checked folder first. 안내.md now sits outside the image's folder,
  // so the default check finds nothing and says documents outside keep the old path.
  await drag(header, undefined, row('그림.svg'));
  const review = page.getByRole('dialog', { name: screenshots ? '그림 참조도 고칠까요?' : 'Update image references?' });
  const folderChoice = review.getByTestId('image-rename-folder');
  await expect(folderChoice).toHaveValue([root, '원본'].join(separator));
  await expect(review.getByTestId('image-rename-documents')).toHaveCount(0);
  await expect(review.getByTestId('image-rename-scope')).toContainText('원본');
  if (screenshots) {
    await page.screenshot({ path: 'tmp/image-rename-scope-2662/move-1440-ko-dark.png' });
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    await page.screenshot({ path: 'tmp/image-rename-scope-2662/move-1440-ko-light.png' });
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  }
  // Picking the folder holding both finds 안내.md, whose reference cannot reach the other tree.
  const imageCheck = page.waitForResponse(response => response.url().endsWith('/api/file') && response.request().method() === 'PATCH');
  await folderChoice.selectOption(root);
  expect((await imageCheck).status()).toBe(400);
  await expect(review.getByRole('button', { name: screenshots ? '옮기기' : 'Move', exact: true })).toHaveAccessibleDescription(screenshots ? /그림이나 파일 링크를 유지할 수 없습니다/ : /Cannot preserve image or link references/);
  await expect(folderChoice).toHaveValue([root, '원본'].join(separator));
  await review.getByRole('button', { name: screenshots ? '취소' : 'Cancel', exact: true }).click();
  await expect(review).toBeHidden();
  await expect(row('그림.svg')).toHaveAttribute('data-path', [root, '원본', '그림.svg'].join(separator));
  const unsafe = page.waitForResponse(response => response.url().endsWith('/api/file') && response.request().method() === 'PATCH');
  await drag(row('하위'));
  expect((await unsafe).status()).toBe(400);
  await expect(error).toContainText(screenshots ? '다른 폴더를 선택하거나 참조 경로를 확인하세요' : 'Choose another folder or check the references');
  await waitForActivePath(page, moved);
  await expect(tab).toHaveAttribute('id', tabId);
  await expect.poll(() => figure.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  if (screenshots) await page.screenshot({ path: 'tmp/file-move-evidence/cross-refusal-1440-ko-dark.png' });
  await page.getByRole('button', { name: screenshots ? '오류 닫기' : 'Dismiss error', exact: true }).click();
  // At the tree heading the same image is within one parent of the destination.
  await drag(header);
  const guide = [other, '안내.md'].join(separator);
  await waitForActivePath(page, guide);
  await expect(tab).toHaveAttribute('id', tabId);
  expect((await (await read(guide)).json()).source).toContain('../이동 시험/원본/그림.svg');
  await expect.poll(() => figure.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  const text = row('참고.txt');
  await text.click();
  await waitForActivePath(page, [root, '대상', '참고.txt'].join(separator));
  await drag(header, undefined, text);
  const across = [other, '참고.txt'].join(separator);
  await waitForActivePath(page, across);
  // The two tree listings refresh independently after the active tab changes path.
  await expect.poll(() => text.evaluateAll(items => items.map(item => item.dataset.path))).toEqual([across]);
  expect((await (await read(across)).json()).source).toContain('Synthetic reference.');
}
