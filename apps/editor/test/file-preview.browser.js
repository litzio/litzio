// Actual folder/media Host requests; document state remains owned by the same editor instance.
async (page, { expectChildErrors, closeSettingsDialog, openDocument, screenshots, expect, waitForExplorerLayout, brand }) => {
  page.setDefaultTimeout(10000);
  const longDialogFailures = [];
  const longDialogLayouts = [];
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const origin = page.url().split('/').slice(0,3).join('/');
  const initial = await (await page.request.get(origin + '/api/document', { headers: { Connection: "close" } })).json();
  const sep = initial.path.includes('\\') ? '\\' : '/';
  const root = [...initial.path.split(sep).slice(0, -4), 'tmp', 'file-preview'].join(sep);
  await openDocument(page, root + sep + 'document.md');
  await page.getByRole('tab', {name:'document.md', exact:true, selected:true}).waitFor();
  const row = name => page.getByTestId('sidebar').getByRole('treeitem', { name, exact: true });
  // Keyboard preview actions retain the short metadata draft; outside pointer clicks complete it.
  const activate = async target => { await target.focus(); await expect(target).toBeFocused(); await target.press('Enter'); };
  const dialogFocus = () => page.waitForFunction(() => document.querySelector('[data-slot="dialog-content"]')?.contains(document.activeElement));
  let previewTarget;
  const activateRow = async name => {
    previewTarget = root + sep + name;
    await waitForExplorerLayout(page);
    const expand=page.getByRole('button',{name:'Expand Explorer',exact:true});
    if(await expand.isVisible()) await activate(expand);
    await activate(row(name)); await dialogFocus();
  };
  const dialog = () => page.locator('[data-slot="dialog-content"]');
  const editor = page.locator('[data-document-tab][data-active=true] .document-editor');
  const snapshot = () => editor.evaluate(el => ({ json: JSON.stringify(el.editor.getJSON()), selection: el.editor.state.selection.toJSON(), undo: el.editor.can().undo() }));
  let documentReads = 0, leaks = 0;
  const writes = [];
  page.on('request', request => {
    if (request.url().includes('/api/document?')) documentReads++;
    const method = request.method();
    const route = request.url().split('?')[0];
    // These read operations use POST. Other mutation-shaped requests remain forbidden during preview.
    const connectionRead = method === 'POST' && route === origin + '/api/reviews'
      && ['generated-find','workspace-find'].includes(request.postDataJSON()?.action);
    const screenCatalog = method === 'POST' && route === origin + '/api/plugin-screens'
      ? request.postDataJSON() : undefined;
    const screenCatalogRead = screenCatalog?.action === 'screens' && screenCatalog.screenCode === false
      && typeof screenCatalog.openWindow === 'string' && /^\d+(?:-\d+){3}$/.test(screenCatalog.openWindow)
      && typeof screenCatalog.openTake === 'boolean' && Object.keys(screenCatalog).length === 4;
    const sourceList = method === 'POST' && route === origin + '/api/plugins'
      && request.postDataJSON()?.action === 'source-list';
    const workflowRuns = method === 'POST' && route === origin + '/api/workflows'
      && request.postDataJSON()?.action === 'runs';
    const readerLookup = method === 'POST' && route === origin + '/api/timeseries' && request.postDataJSON()?.action === 'readers';
    if (readerLookup) {
      const body = request.postDataJSON();
      check(Object.keys(body).length === 2 && body.path === previewTarget,
        'Only reader discovery for the selected preview file is allowed');
    } else if (connectionRead) check(request.postDataJSON().root === root, 'Preview connection discovery escaped its opened folder');
    else if (!screenCatalogRead && !sourceList && !workflowRuns && ['PUT','POST','DELETE'].includes(method)) writes.push(`${method} ${route.startsWith(origin + '/') ? route.slice(origin.length) : '(another origin)'}`);
    if (request.url().includes('preview-leak') || request.url().includes('svg11.dtd')) leaks++;
  });
  for (const name of ['archive.zip', 'README']) {
    previewTarget = root + sep + name;
    await row(name).focus(); await row(name).press('Enter');
    await dialog().getByText('This file cannot be edited in Litzio.', {exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await dialog().waitFor({state:'detached'});
    check(await row(name).evaluate(el => document.activeElement === el), 'Other-file close must return to its row');
  }
  await editor.locator('p').filter({hasText:'Alpha.'}).click();
  await page.keyboard.press('End'); await page.keyboard.type(' Dirty.');
  await editor.locator('h2').hover();
  await page.getByTestId('label-target-edit').filter({visible:true}).click();
  const draft = page.getByTestId('label-target-input');
  await draft.fill('section-draft');
  const before = await snapshot();
  for (const name of ['diagram.svg', 'photo.PNG', 'doctype.svg', 'active.svg']) {
    await activateRow(name);
    await dialog().getByRole('img', {name,exact:true}).waitFor();
    if (name === 'doctype.svg') {
      check(await dialog().getByRole('img').evaluate(img => img.naturalWidth === 20 && img.naturalHeight === 20), 'DOCTYPE SVG did not decode');
      if (screenshots) await page.screenshot({path:'tmp/file-preview-capture/doctype.png'});
    }
    await page.keyboard.press('Control+s');
    await activate(dialog().getByRole('button', {name:'Close',exact:true}));
    await dialog().waitFor({state:'detached'});
    check(await row(name).evaluate(el => document.activeElement === el), 'Image close must return to its row');
    check(JSON.stringify(await snapshot()) === JSON.stringify(before), 'Preview changed document, selection or undo');
    check(await draft.inputValue() === 'section-draft', 'Preview lost the unapplied draft');
    check((await page.getByTestId('status').innerText()).includes('Unsaved'), 'Dirty/draft status was lost');
  }
  check(documentReads === 0 && writes.length === 0, `File preview must never open/save a document or choose/copy an image (document reads: ${documentReads}, mutations: ${writes.join(', ')})`);
  check(leaks === 0 && !(await page.evaluate(() => window.__previewExecuted)), 'SVG executed or requested an external resource');
  await activateRow('archive.zip');
  await activate(dialog().getByRole('button', { name: 'Browse official plugins', exact: true }));
  const official = page.locator('#sidebar-plugins').getByRole('button', { name: /^Official source/ });
  await expect(official).toHaveAttribute('aria-expanded', 'true');
  await expect(official).toBeInViewport();
  await activate(page.getByRole('button', { name: 'Expand Explorer', exact: true }));
  await expect(page.locator('#panel-plugins')).toHaveCount(0);
  const direct = await page.context().newPage();
  try {
    const svgUrl = `${origin}/api/file-preview?root=${encodeURIComponent(root)}&path=${encodeURIComponent(root + sep + 'active.svg')}`;
    expectChildErrors(direct, svgUrl);
    await direct.goto(svgUrl);
    check(!(await direct.evaluate(() => window.__previewExecuted)), 'Direct SVG navigation executed script');
  } finally { await direct.close(); }
  for (const width of [1440, 640]) {
    await page.setViewportSize({width, height:900});
    await activateRow('diagram.svg');
    await dialog().getByRole('img').waitFor();
    // A cached image can appear before Dialog's asynchronous initial focus. Escape must
    // exercise the preview's keyboard owner, not the still-focused narrow sidebar row.
    await page.waitForFunction(() => document.querySelector('[data-slot="dialog-content"]')?.contains(document.activeElement), null, {timeout:5000});
    const box = await dialog().boundingBox();
    check(box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= 900, 'Preview exceeds viewport');
    if (screenshots) await page.screenshot({path:`tmp/file-preview-capture/image-${width}.png`});
    await page.keyboard.press('Escape'); await dialog().waitFor({state:'detached'});
    await activateRow('archive.zip');
    if (screenshots) await page.screenshot({path:`tmp/file-preview-capture/file-${width}.png`});
    await page.keyboard.press('Escape'); await dialog().waitFor({state:'detached'});
  }
  // Escape from the previous narrow preview may also close the overlay sidebar.
  const expand = page.getByRole('button', {name:'Expand Explorer',exact:true});
  if (await expand.isVisible()) await activate(expand);
  await activateRow('긴파일이름' + 'unbrokenfilename'.repeat(8) + '.zip');
  await measureLongDialog('preview', dialog());
  await page.keyboard.press('Escape'); await dialog().waitFor({state:'detached'});
  check(!longDialogFailures.length, `Long preview overflow: ${JSON.stringify(longDialogLayouts)}`);
  await page.setViewportSize({width:1440,height:900});
  // A damaged/failed response stays inside the modal; closing before a late load never reopens it.
  let release, finish;
  const gate = new Promise(resolve => { release = resolve; });
  const finished = new Promise(resolve => { finish = resolve; });
  const delayed = async route => { await gate; try { await route.fulfill({status:200, contentType:'image/png', body:'invalid image'}); } finally { finish(); } };
  await page.route('**/api/file-preview?*', delayed);
  await activateRow('delayed.png');
  await dialog().getByRole('status').waitFor();
  await page.keyboard.press('Escape'); await dialog().waitFor({state:'detached'});
  release(); await finished; await page.unroute('**/api/file-preview?*', delayed);
  await activateRow('README');
  await dialog().getByText('This file cannot be edited in Litzio.',{exact:true}).waitFor();
  await page.keyboard.press('Escape'); await dialog().waitFor({state:'detached'});
  const damaged = route => route.fulfill({status:200, contentType:'image/png', body:'invalid image'});
  await page.route('**/api/file-preview?*', damaged);
  await activateRow('broken.png');
  await dialog().getByRole('alert').waitFor();
  await page.keyboard.press('Escape'); await dialog().waitFor({state:'detached'});
  await page.unroute('**/api/file-preview?*', damaged);
  await activate(page.getByRole('button',{name:'Settings',exact:true})); await page.getByTestId('settings-dialog').locator('nav button[aria-current=page]').and(page.locator(':focus')).waitFor();
  await page.getByTestId('ui-language').selectOption('ko');
  await page.keyboard.press('Escape'); await dialog().waitFor({state:'detached'});
  await activateRow('diagram.svg');
  await dialog().getByText('읽기 전용 이미지 미리보기',{exact:true}).waitFor();
  if (screenshots) await page.screenshot({path:'tmp/file-preview-capture/image-ko.png'});
  await page.keyboard.press('Escape'); await dialog().waitFor({state:'detached'});
  await activateRow('README');
  await dialog().getByText('이 파일은 Litzio에서 편집할 수 없습니다.',{exact:true}).waitFor();
  await page.keyboard.press('Escape'); await dialog().waitFor({state:'detached'});
  await activate(page.getByRole('button',{name:'설정',exact:true})); await page.getByTestId('settings-dialog').locator('nav button[aria-current=page]').and(page.locator(':focus')).waitFor();
  await page.getByTestId('ui-language').selectOption('en');
  await page.keyboard.press('Escape'); await dialog().waitFor({state:'detached'});
  check(JSON.stringify(await snapshot()) === JSON.stringify(before) && await draft.inputValue() === 'section-draft', 'Late/error or translated preview lost editor state');
  await row('reading.pdf').dblclick();
  await row('reading.pdf').dblclick();
  await expect(page.getByRole('tab',{name:'reading.pdf',exact:true})).toHaveCount(1);
  await page.getByRole('tab',{name:'reading.pdf',exact:true}).press('ArrowLeft');
  await page.getByRole('tab',{name:/^document\.md/,selected:true}).press('ArrowRight');
  const pdf = page.locator('.pdf-viewer');
  await expect(pdf.locator('.textLayer').first()).toContainText('Selectable PDF text');
  await page.keyboard.press('F11');
  await expect(page.getByRole('button',{name:'Exit full screen'})).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.command-center-trigger')).toBeHidden();
  await expect(pdf.getByRole('button',{name:'Zoom in',exact:true})).toBeEnabled();
  // The browser profile can retain a synthetic conversation from an earlier scenario.
  await page.evaluate(prefix => localStorage.removeItem(prefix + '.assistantConversation.v2'), brand.storagePrefix);
  // Exercise the dock without depending on a model provider in the test environment.
  await page.route('**/api/assistant/settings', route => route.fulfill({
    json:{provider:'codex', permissionMode:'opened-folders', model:'gpt-6-luna', reasoningEffort:'low'},
  }));
  await page.route('**/api/assistant/models*', route => route.fulfill({
    json:{provider:'codex', fullAccessAllowed:false, models:[], updatedAt:1793590000000},
  }));
  await page.route('**/api/assistant/diagnostics*', route => route.fulfill({json:{provider:'codex', connected:false, checkedAt:0}}));
  await page.route('**/api/assistant/environment*', route => route.fulfill({
    json:{cwd:'C:/assistant', instructions:'C:/assistant/AGENTS.md', skills:[]},
  }));
  const titleAssistant = page.locator('.title-actions .assistant-trigger');
  const assistantPanel = page.getByTestId('assistant-panel');
  await titleAssistant.click();
  await expect(assistantPanel).toBeVisible();
  await expect.poll(async () => {
    const tab = await pdf.boundingBox(), panel = await assistantPanel.boundingBox();
    return tab.x + tab.width - panel.x;
  }).toBe(0);
  await titleAssistant.click();
  await page.keyboard.press('F11');
  await expect(page.getByRole('tab',{name:'reading.pdf',selected:true})).toBeVisible();
  await page.getByRole('button',{name:'Tab actions',exact:true}).click();
  await page.getByRole('menuitem',{name:'View full screen',exact:true}).click();
  await expect(page.locator('.command-center-trigger')).toBeHidden();
  await expect(pdf.locator('.textLayer').first()).toContainText('Selectable PDF text');
  await page.keyboard.press('F11');
  await expect(page.getByRole('tab',{name:'reading.pdf',selected:true})).toBeVisible();
  await expect(pdf.getByRole('spinbutton',{name:'Page',exact:true})).toHaveValue('1');
  // Text-only PDFs miss decoder asset failures: require the CCITT image's black center.
  await expect.poll(() => pdf.locator('canvas').first().evaluate(canvas => {
    const pixel = canvas.getContext('2d').getImageData(Math.round(canvas.width * 90 / 612), Math.round(canvas.height * 172 / 792), 1, 1).data;
    return [...pixel];
  })).toEqual([0, 0, 0, 255]);
  const sheet = pdf.locator('.pdf-page').first();
  const beforeZoom = await sheet.evaluate(el => el.getBoundingClientRect().width);
  await pdf.getByRole('button',{name:'Zoom in',exact:true}).click();
  await expect.poll(() => sheet.evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(beforeZoom);
  const text = pdf.locator('.textLayer span').first();
  await expect(text).toHaveText("Selectable PDF text");
  // A zoomed page must remain reachable across its full width, including with native scrollbars visible.
  const pages = pdf.locator('.pdf-scroll');
  await pages.hover();
  await page.mouse.wheel(10000, 0);
  await expect.poll(() => pages.evaluate(view => view.scrollLeft > 0 &&
    view.querySelector('.pdf-page').getBoundingClientRect().right <= view.getBoundingClientRect().left + view.clientWidth + 1)).toBe(true);
  await page.mouse.wheel(-10000, 0);
  await expect.poll(() => pages.evaluate(view => view.scrollLeft)).toBe(0);
  await text.dblclick({position:{x:12,y:10}});
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toContain('Selectable');
  await pdf.getByRole('spinbutton',{name:'Page',exact:true}).fill('2');
  await pdf.getByRole('spinbutton',{name:'Page',exact:true}).press('Enter');
  await expect(pdf.getByRole('spinbutton',{name:'Page',exact:true})).toHaveValue('2');
  const pageNumber = pdf.getByRole('spinbutton',{name:'Page',exact:true});
  const scrollTop = () => pdf.locator('.pdf-scroll').evaluate(el => el.scrollTop);
  const pageStart = await scrollTop();
  await pdf.locator('.pdf-scroll').hover();
  await page.mouse.wheel(0,120);
  await expect.poll(scrollTop).toBeGreaterThan(pageStart);
  const middle = await scrollTop();
  await pageNumber.click();
  await pageNumber.press('Tab');
  expect(await scrollTop()).toBe(middle);
  await pageNumber.fill('');
  await pageNumber.press('Tab');
  await expect(pageNumber).toHaveValue('2');
  expect(await scrollTop()).toBe(middle);
  await pageNumber.fill('1');
  await pageNumber.press('Tab');
  await expect.poll(scrollTop).toBeLessThan(pageStart);
  await pdf.getByRole('button',{name:'Fit width',exact:true}).click();
  await pdf.getByRole('spinbutton',{name:'Page',exact:true}).fill('1');
  await pdf.getByRole('spinbutton',{name:'Page',exact:true}).press('Enter');
  if (screenshots) {
    for (const [width,language,theme] of [[1440,'en','light'],[640,'ko','dark']]) {
      await page.setViewportSize({width,height:900});
      await page.getByTestId('activity-bar').locator('[data-open-settings]').click();
      await page.getByTestId('theme').selectOption(theme);
      await page.getByTestId('ui-language').selectOption(language);
      await closeSettingsDialog(page);
      await page.getByRole('tab',{name:'reading.pdf',exact:true}).click();
      const collapse=page.getByRole('button',{name:'탐색기 접기',exact:true});
      if (width === 640 && await collapse.isVisible()) await collapse.click();
      await expect(pdf.locator('.textLayer').first()).toContainText('Selectable PDF text');
      await expect.poll(() => sheet.evaluate(el => el.getBoundingClientRect().width)).toBeLessThan(width);
      await page.screenshot({path:`tmp/file-preview-capture/pdf-${width}.png`});
    }
    await page.getByRole('button',{name:'탐색기 펼치기',exact:true}).click();
    await page.getByTestId('activity-bar').locator('[data-open-settings]').click();
    await page.getByTestId('theme').selectOption('light');
    await page.getByTestId('ui-language').selectOption('en');
    await closeSettingsDialog(page);
  }
  await row('broken.pdf').dblclick();
  await expect(page.locator('.pdf-viewer:visible').getByRole('alert')).toContainText('The PDF could not be opened.');
  await page.getByRole('button', { name: 'Close broken.pdf', exact: true }).click();
  await page.getByRole('button', { name: 'Close reading.pdf', exact: true }).click();
  await page.getByTestId("folder").filter({ hasText: "file-preview" }).getByRole("button", { name: "More actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Close folder", exact: true }).click();
  await expect(page.getByTestId("folder").filter({ hasText: "file-preview" })).toHaveCount(0);
  const head = page.waitForResponse(r => r.request().method() === 'HEAD' && r.url().includes('reading.pdf'));
  await page.keyboard.press("Control+/");
  await page.getByRole("combobox", { name: "Search documents and commands" }).fill(">reopen closed tab");
  await page.getByRole("option", { name: "Reopen closed tab", exact: true }).click();
  expect((await head).ok()).toBeTruthy();
  await expect(pdf.locator('.textLayer').first()).toContainText('Selectable PDF text');
  return {longDialogLayouts, readOnly:true, dirtyDraftSelectionUndo:true, focus:true, svgIsolation:true, errorLateResponse:true, i18n:true, widths:[1440,640]};
  async function measureLongDialog(name, dialog) {
    await dialog.waitFor();
    for (const width of [1440,640]) {
      await page.setViewportSize({width,height:900});
      await page.evaluate(async () => { await document.fonts.ready; document.querySelector('.document-scroll[data-active="true"]').scrollTo(0,0); });
      const layout = await dialog.evaluate(node => {
        const box=node.getBoundingClientRect();
        return {width:node.clientWidth,scroll:node.scrollWidth,dpr:devicePixelRatio,zoom:visualViewport.scale,font:getComputedStyle(node).fontFamily,
          text:[...node.querySelectorAll('[data-slot="dialog-title"], [data-slot="dialog-description"] p, :scope > p')].map(p=>({width:p.clientWidth,scroll:p.scrollWidth})),
          buttons:[...node.querySelectorAll('button')].map(b=>{const r=b.getBoundingClientRect();return {text:b.textContent,inside:r.left>=box.left && r.right<=box.right && r.top>=box.top && r.bottom<=box.bottom};})};
      });
      longDialogLayouts.push({name,viewport:width,...layout});
      if (screenshots) await page.screenshot({path:`tmp/401-${name}-${width}.png`});
      if (layout.scroll>layout.width || layout.text.some(p=>p.scroll>p.width) || !layout.buttons.every(b=>b.inside)) longDialogFailures.push({name,viewport:width,...layout});
      else for (const b of await dialog.getByRole('button').all()) await b.click({trial:true});
    }
    await page.setViewportSize({width:1440,height:900});
  }

}
