async (page, { expect, brand, screenshots, assistantFixture, openFolderPicker }) => {
  const settings = { provider: 'codex', permissionMode: 'full-access', model: 'gpt-6-luna', reasoningEffort: 'low' };
  await page.route('**/api/assistant/settings*', r => r.fulfill({ json: settings }));
  await page.route('**/api/assistant/models*', r => r.fulfill({ json: { provider: 'codex', models: [{ ...settings, displayName: 'Luna', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] }] } }));
  await page.route('**/api/assistant/diagnostics*', r => r.fulfill({ json: { connected: true, account: {} } }));
  const past = { ...settings, id: 'past', title: '지난 대화', folders: [], createdAt: 1, updatedAt: 1, turns: [{ id: 'past-1', status: 'completed', items: [{ id: 'past-a', kind: 'assistant', text: '지난 답변입니다.' }] }] };
  const uploads = [];
  await page.route('**/api/assistant/conversations*', r => {
    const request = r.request();
    if (request.method() !== 'POST') return r.fulfill({ json: /[?&]id=past/.test(request.url()) ? past : [past] });
    const body = request.postDataJSON();
    if (body.action !== 'upload-image') return r.fulfill({ json: past });
    uploads.push(body.mime);
    const name = `clipboard-${uploads.length}.png`;
    return r.fulfill({ json: { path: 'C:/assistant/attachments/' + name, name, kind: 'image', pastedImage: true } });
  });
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

  // #2788: files another program drags in. CDP drags real files, so the browser would open an unhandled one.
  const folder = place.path, repository = folder.replace(/[\\/]tmp[\\/]assistant$/, '');
  const real = name => repository + folder[repository.length] + name.replaceAll('/', folder[repository.length]);
  const image = real('docs/design/assets/app-icon-170/windows-taskbar.png'), outside = real('README.md'), hidden = real('.gitignore'), directory = real('docs');
  const cdp = await page.context().newCDPSession(page);
  const drag = async (type, files, at) => {
    const box = await at.boundingBox();
    await cdp.send('Input.dispatchDragEvent', { type, x: box.x + box.width / 2, y: box.y + box.height / 2, data: { items: [], files, dragOperationsMask: 1 } });
  };
  // Moving to another element only enters it; the position after that is a dragover, as while a real drag continues.
  const over = async (files, at = panel) => { for (const type of ['dragEnter', 'dragOver', 'dragOver']) await drag(type, files, at); };
  const drop = async files => { await over(files); await drag('drop', files, panel); };
  const indicator = page.locator('.editor-tab-drop-indicator'), message = panel.getByRole('textbox', { name: '비서에게 메시지' });
  const chips = panel.locator('.assistant-composer .assistant-reference'), images = panel.locator('.assistant-composer .assistant-image-preview');
  const alert = panel.getByRole('alert'), address = page.url();
  const clear = async () => { for (const remove of [chips, images]) while (await remove.count()) await remove.first().getByRole('button').click(); };

  // A drag that ends without a drop leaves no highlight. Outside the Assistant nothing shows.
  await over([outside]);
  await expect.poll(async () => JSON.stringify(await indicator.boundingBox()) === JSON.stringify(await panel.boundingBox())).toBe(true);
  await over([outside], page.locator('.document-stage'));
  await expect(indicator).toHaveCount(0);
  await over([outside]);
  await expect(indicator).toHaveCount(1);
  // Leaving the window and Esc both end in a dragleave to nowhere; CDP's dragCancel sends the page nothing.
  await panel.dispatchEvent('dragleave');
  await expect(indicator).toHaveCount(0);

  // Tabs cannot be dragged in full screen, but files can still come from another program.
  await page.locator('.title-actions').getByRole('button', { name: '전체화면', exact: true }).click();
  await expect(page.getByTestId('activity-bar')).toBeHidden();
  await over([outside]);
  await expect(indicator).toHaveCount(1);
  await panel.dispatchEvent('dragleave');
  await page.locator('.title-actions').getByRole('button', { name: '전체화면 끝내기', exact: true }).click();
  await expect(page.getByTestId('activity-bar')).toBeVisible();

  // A browser knows no paths: an image is added like a pasted one and the rest is refused together.
  await clear();
  await message.fill('쓰던 글');
  await drop([directory, image, outside]);
  await expect(images).toHaveCount(1);
  expect(uploads).toEqual(['image/png']);
  await expect(chips).toHaveCount(0);
  await expect(alert).toHaveText('추가하지 못한 파일\ndocs: 폴더는 추가할 수 없습니다.\nREADME.md: 브라우저에서는 파일의 위치를 알 수 없습니다. ‘파일 추가’를 사용하세요.', { useInnerText: true });
  await expect(message).toBeFocused();
  await expect(message).toHaveValue('쓰던 글');
  await expect(indicator).toHaveCount(0);
  expect(page.url()).toBe(address);
  // The reasons leave the composer's controls visible.
  expect((await alert.boundingBox()).y + (await alert.boundingBox()).height).toBeLessThanOrEqual((await panel.locator('.assistant-composer').boundingBox()).y);
  await clear();

  // The Desktop bridge stand-in gives the paths; `unsaved` names files that are not on disk.
  const desktop = (unsaved = []) => page.evaluate(({ files, unsaved }) => {
    window.litzioDesktop = { pathForFile: file => unsaved.includes(file.name) ? '' : files.find(path => path.endsWith(file.name)) ?? '' };
  }, { files: [assistantFixture.document, image, outside, hidden, directory], unsaved });
  await desktop();
  await mode.click();
  await page.getByRole('menuitem', { name: '전체 접근' }).click();
  await drop([outside, hidden, image, directory]);
  await expect(chips).toHaveText(['README.md', 'windows-taskbar.png']);
  await expect(alert).toHaveText('추가하지 못한 파일\n.gitignore: 숨김 파일이나 링크이거나 더 이상 없는 파일입니다.\ndocs: 폴더는 추가할 수 없습니다.', { useInnerText: true });
  await drop([outside]);
  await expect(alert).toHaveCount(0);
  await expect(chips).toHaveCount(2);
  await clear();
  // A result that arrives after the composer moved to another conversation is not added there.
  let release; const held = new Promise(resolve => { release = resolve; });
  await page.route('**/api/folder-browse*', async r => { await held; await r.continue(); });
  await panel.getByRole('button', { name: '대화 기록' }).click();
  await panel.getByRole('button', { name: /지난 대화/ }).first().click();
  await expect(panel).toContainText('지난 답변입니다.');
  const listed = page.waitForResponse('**/api/folder-browse*');
  await drop([outside]);
  await expect(panel.getByRole('button', { name: '메시지 보내기' })).toBeDisabled();
  await panel.getByRole('button', { name: '새 대화' }).click();
  await expect(panel.locator('.assistant-turn')).toHaveCount(0);
  release(); await listed;
  await expect(panel.getByRole('button', { name: '메시지 보내기' })).toBeEnabled();
  await expect(chips).toHaveCount(0);
  await page.unroute('**/api/folder-browse*');

  // Limited access takes files of the favorite folders only. An image that is not on disk is still added.
  await page.evaluate(() => { delete window.litzioDesktop; });
  await openFolderPicker(page, 'ko');
  await page.getByTestId('folder-path').fill(folder);
  await page.getByTestId('folder-open').click();
  await expect(panel).toContainText('열린 폴더 1개');
  await mode.click();
  await page.getByRole('menuitem', { name: '읽기 전용' }).click();
  await desktop(['windows-taskbar.png']);
  await drop([assistantFixture.document, outside, image]);
  await expect(chips).toHaveText(['document.md']);
  await expect(images).toHaveCount(1);
  await expect(alert).toHaveText('추가하지 못한 파일\nREADME.md: 즐겨찾기 폴더 안의 파일만 추가할 수 있습니다.', { useInnerText: true });
  await desktop(['README.md']);
  await drop([outside]);
  await expect(alert).toHaveText('추가하지 못한 파일\nREADME.md: 이 PC에 저장된 파일이 아닙니다. 저장한 뒤 추가하세요.', { useInnerText: true });
  if (screenshots) {
    // Visual review only (#2788), with made-up names: the listing and the paths are stand-ins.
    await clear();
    await desktop();
    await drop([assistantFixture.document]);
    await expect(alert).toHaveCount(0);
    await clear();
    const names = ['시험 결과.csv', '검토 의견.docx', '측정 화면.png'];
    await page.route('**/api/folder?*', r => r.fulfill({ json: { root: folder, path: folder, entries: names.map(name => ({ name, kind: 'file', path: folder + '/' + name })) } }));
    await page.evaluate(({ folder, names }) => {
      window.litzioDesktop = { pathForFile: file => names.includes(file.name) ? folder + '/' + file.name : 'D:/보관/' + file.name };
    }, { folder, names });
    await message.fill('시험 결과와 검토 의견을 비교해 주세요.');
    const look = async (width, theme) => {
      await page.setViewportSize({ width, height: 900 });
      // A chip under the pointer would show its full path.
      await page.mouse.move(width / 2, 899);
      await expect(page.locator('[data-slot="tooltip-content"]')).toHaveCount(0);
      await page.locator('html').evaluate((html, value) => { html.dataset.theme = value; }, theme);
    };
    const shot = name => page.screenshot({ path: `docs/design/assets/os-drop-2788/${name}.png`, animations: 'disabled', style: '.activity-bar-status { visibility: hidden; }' });
    await look(1440, 'light');
    await over([outside, image]);
    await expect(indicator).toHaveCount(1);
    await shot('drag-panel-1440-ko-light');
    await panel.dispatchEvent('dragleave');
    await panel.evaluate((element, names) => {
      const data = new DataTransfer();
      for (const name of names) data.items.add(new File(['x'], name));
      element.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
    }, [...names, '지난해 결과.xlsx', '회의 녹음.m4a']);
    await expect(chips).toHaveCount(3);
    await expect(alert).toContainText('지난해 결과.xlsx, 회의 녹음.m4a: 즐겨찾기 폴더 안의 파일만 추가할 수 있습니다.');
    await look(1440, 'dark');
    await shot('partial-1440-ko-dark');
    await look(640, 'dark');
    await shot('partial-640-ko-dark');
  }
  await page.evaluate(() => { delete window.litzioDesktop; });
}
