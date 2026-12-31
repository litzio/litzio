async (page, { openPath, reloadDocument, activeDocument, screenshots = false, removeTabFixture, expect }) => {
  const check = (ok, why) => { if (!ok) throw new Error(why); };
  const origin = page.url().split('/').slice(0, 3).join('/');
  const loaded = await (await page.request.get(`${origin}/api/document`, { headers: { Connection: "close" } })).json();
  const sep = loaded.path.includes('\\') ? '\\' : '/';
  const root = loaded.path.split(sep).slice(0, -4).join(sep);
  const file = [root, 'tmp', 'document-tabs', 'technical-1.md'].join(sep);
  const normalizationFile = [root, 'tmp', 'document-tabs', 'normalization.md'].join(sep);
  await openPath(page, normalizationFile);
  const pending = page.getByRole('button', { name: /^Saving will normalize Markdown|^저장하면 표기가 정리됩니다/ });
  const normalizationStatus = page.getByTestId('status');
  const language = async value => page.evaluate(async value => {
    await (await import('/src/i18n.ts')).i18n.changeLanguage(value);
    await document.fonts.ready;
  }, value);
  const normalizationCapture = async (name, mask = []) => {
    if (screenshots) await page.screenshot({ path: `tmp/2068-normalization/${name}.png`, mask: [...mask, page.locator('.activity-bar-status')], maskColor: '#e5e7eb' });
  };
  const normalizedDialog = page.getByTestId('save-comparison');
  const tooltip = page.locator('[data-slot="tooltip-content"][data-open]');
  await expect(pending).toBeVisible();
  await page.setViewportSize({ width: 640, height: 900 });
  await expect(pending).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('save')).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1440, height: 900 });
  if (screenshots) {
    await page.emulateMedia({ colorScheme: 'light' });
    await language('ko');
    await page.mouse.move(0, 0);
    await normalizationCapture('01-open-1440');
    await page.setViewportSize({ width: 1920, height: 1080 });
    await normalizationCapture('05-open-1920');
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await page.getByTestId('save').focus();
  await page.keyboard.press('Shift+Tab');
  await expect(pending).toBeFocused();
  await expect(tooltip).toHaveText(screenshots ? '저장하면 표기가 정리됩니다' : 'Saving will normalize Markdown.');
  if (screenshots) {
    await pending.hover();
    await normalizationCapture('02-hover-1440');
  }
  await page.keyboard.press('Enter');
  await expect(normalizedDialog.getByRole('region', { name: /Source differences|소스 변경 내용/ })).toBeVisible();
  await normalizationCapture('03-comparison-1440', [normalizedDialog.getByText(normalizationFile, { exact: true })]);
  await page.keyboard.press('Escape');
  await expect(normalizedDialog).toHaveCount(0);
  await expect(pending).toBeFocused();
  await language('en');
  await page.getByRole('button', { name: 'File actions', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Changes before saving' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Slash');
  const center = page.getByRole('dialog', { name: 'Command center' });
  await center.getByRole('combobox').fill('> Changes before saving');
  await center.getByRole('option', { name: 'Changes before saving' }).click();
  await expect(normalizedDialog.getByRole('region', { name: 'Source differences' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(normalizedDialog).toHaveCount(0);
  if (screenshots) await language('ko');
  const saveNormalization = async () => {
    const reply = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/api/document'));
    await page.getByTestId('save').click();
    return (await reply).json();
  };
  const first = await saveNormalization();
  check(first.normalizedLineCount === 3, 'First Save must report three normalized lines');
  await expect(pending).toHaveCount(0);
  await normalizationStatus.hover();
  await expect(tooltip).toHaveText(screenshots ? '표기 3줄 정리됨' : 'Markdown lines normalized: 3');
  await normalizationCapture('04-saved-1440');
  const again = await saveNormalization();
  check(again.normalizedLineCount === 0 && again.revision === first.revision, 'Second Save must keep normalized bytes');
  await language('en');
  await reloadDocument(page);
  await expect(pending).toHaveCount(0);
  await openPath(page, file);
  await activeDocument(page).locator(".document-title-input").fill("Converter report");
  await page.getByTestId('save').click();
  await page.locator('[data-testid="status"][data-operation="saved"]').waitFor();
  const editor = () => activeDocument(page).locator('.document-editor');
  const read = async () => (await (await page.request.get(`${origin}/api/document?path=${encodeURIComponent(file)}`, { headers: { Connection: "close" } })).json());
  const records = () => page.evaluate(async () => (await import('/src/recovery-storage.ts')).recoveryStorage.list());
  const dialog = () => page.getByTestId('save-comparison');
  const menu = () => page.getByRole('button', { name: 'File actions', exact: true });
  const compare = async () => {
    await menu().click();
    await page.getByRole('menuitem', { name: 'Changes before saving', exact: true }).click();
    await dialog().waitFor();
  };
  const close = async () => { await page.keyboard.press('Escape'); await dialog().waitFor({ state: 'detached' }); };
  const layouts = [];
  const capture = async name => {
    for (const language of ['en', 'ko']) for (const width of [640, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(async language => { await (await import('/src/i18n.ts')).i18n.changeLanguage(language); await document.fonts.ready; }, language);
      await page.getByRole(name === 'comparison' ? 'heading' : 'menuitem', {
        name: language === 'ko' ? '저장 전 변경 내용 보기' : 'Changes before saving', exact: true,
      }).waitFor();
      const geometry = await page.getByRole(name === 'comparison' ? 'dialog' : 'menu').evaluate(node => {
        const r = node.getBoundingClientRect();
        return { left: r.left, right: r.right, width: node.clientWidth, scroll: node.scrollWidth, viewport: innerWidth };
      });
      check(geometry.scroll <= geometry.width && geometry.left >= 0 && geometry.right <= width, `${name} overflow: ${JSON.stringify(geometry)}`);
      layouts.push({ name, language, ...geometry });
      if (screenshots) await page.screenshot({ path: `tmp/pre-save-diff/${name}-${language}-${width}.png` });
    }
    await page.evaluate(async () => (await import('/src/i18n.ts')).i18n.changeLanguage('en'));
    await page.setViewportSize({ width: 1440, height: 900 });
  };
  await menu().click();
  check(await page.getByRole('menuitem', { name: 'Changes before saving', exact: true }).isDisabled(), 'Clean document can compare');
  await page.keyboard.press('Escape');
  await editor().locator('h1').first().click();
  await page.keyboard.press('Home');
  await page.keyboard.type('Preview. 미리보기. ');
  // Wait only for the existing recovery recorder to settle before observing its invariance.
  for (let attempt = 0; attempt < 100; attempt++) {
    if ((await records()).some(record => record.recoveryText.includes('Preview.'))) break;
    if (attempt === 99) throw new Error('Applied edit was not recorded');
    await page.waitForTimeout(50);
  }
  const disk = await read();
  const beforeRecords = JSON.stringify(await records());
  const before = await editor().evaluate(node => ({ document: node.editor.getJSON(), selection: node.editor.state.selection.toJSON(), undo: node.editor.can().undo() }));
  await menu().click(); await capture('menu'); await page.keyboard.press('Escape');
  let preview;
  const url = '**/api/document-source?recovery=1';
  const observe = async route => { const response = await route.fetch({ headers: { ...route.request().headers(), Connection: "close" } }); preview = await response.json(); await route.fulfill({ response }); };
  await page.route(url, observe);
  await compare();
  await dialog().getByRole('button', { name: 'Source', exact: true }).click();
  await dialog().getByRole('region', { name: 'Source differences', exact: true }).waitFor();
  check((await dialog().innerText()).includes('Canonical formatting changes are included.'), 'Canonical changes are hidden');
  check(await dialog().locator('mark').count() > 0, 'Missing word highlights');
  await dialog().getByRole('button', { name: 'Next change', exact: true }).click();
  check(await dialog().locator('[data-change-start="1"]').evaluate(node => node === document.activeElement), 'Next did not focus change');
  const requestStarted = Date.now();
  const visualResponse = page.waitForResponse(response => response.url().endsWith('/api/document-compare'));
  await dialog().getByRole('button', { name: 'Visual', exact: true }).click();
  await visualResponse;
  const responseReady = Date.now();
  const visual = dialog().getByTestId('visual-comparison');
  await visual.locator('.document-editor').nth(1).waitFor({ state: 'attached' });
  const twoEditorsReady = Date.now();
  check(await visual.locator('.document-editor').count() === 2, 'Visual must own two full snapshots');
  check(await visual.locator('.document-title-input').count() === 2, 'Preview lost the Read title components');
  check(await visual.locator('.document-title-input').first().inputValue() === 'Converter report', 'Preview title changed');
  await dialog().getByText('1 change', { exact: true }).waitFor();
  check(await visual.getByTestId('visual-change-summary').count() === 1, 'Changed pair must have one shared description');
  check(await visual.getByTestId('visual-change-summary').innerText() === '1 · Text changed', 'Shared description must be brief');
  check(await visual.locator('[data-visual-change="1"][data-kind="removed"]').count() === 1 && await visual.locator('[data-visual-change="1"][data-kind="added"]').count() === 1, 'Visual must reuse Source deletion/addition states');
  check(JSON.stringify(await visual.locator('.visual-diff-marker').allTextContents()) === JSON.stringify(['−', '+']), 'Changed pair needs textual deletion/addition markers');
  await visual.getByTestId('visual-change-summary').hover();
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toContainText(/Text, formatting and links:.*Converter Control.*→/);
  await dialog().getByRole('button', { name: 'About this comparison', exact: true }).hover();
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toContainText('Historical .bib contents are not preserved');
  await page.mouse.move(0, 0);
  await expect(page.locator('[data-slot="tooltip-content"]')).toHaveCount(0);
  await page.evaluate(async () => (await import('/src/i18n.ts')).i18n.changeLanguage('ko'));
  await dialog().getByText('변경 1개', { exact: true }).waitFor();
  check(await visual.getByTestId('visual-change-summary').innerText() === '1 · 텍스트 변경', 'Korean summary must translate');
  await page.evaluate(async () => (await import('/src/i18n.ts')).i18n.changeLanguage('en'));
  const snapshots = await visual.locator('.document-editor').evaluateAll(nodes => nodes.map(node => JSON.stringify(node.editor.getJSON())));
  const instances = await visual.evaluateHandle(root => Array.from(root.querySelectorAll('.document-editor'), node => node.editor));
  await dialog().getByRole('button', { name: 'Next change', exact: true }).click();
  check(await visual.locator('[data-visual-change="1"]').first().evaluate(node => node === document.activeElement), 'Visual next did not reveal the paired change');
  await page.keyboard.type('No input'); await page.keyboard.press('Control+z'); await page.keyboard.press('Control+s');
  // Seed the OS clipboard independently of transient activation from Next change.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await page.evaluate(() => navigator.clipboard.writeText('No pasted input'));
  await page.keyboard.press('Control+v');
  check(JSON.stringify(await visual.locator('.document-editor').evaluateAll(nodes => nodes.map(node => JSON.stringify(node.editor.getJSON())))) === JSON.stringify(snapshots), 'Read preview mutated');
  const fold = visual.getByRole('button', { name: /Unchanged .* blocks ▸/ }).first();
  await fold.waitFor(); await page.keyboard.press("Tab");
  check(await fold.evaluate(node => node === document.activeElement), "Tab did not reach the context disclosure");
  await page.keyboard.press("Enter");
  const collapse = visual.getByRole('button', { name: /Unchanged .* blocks ▾/ }).first();
  check(await collapse.evaluate(node => node === document.activeElement), "Disclosure lost keyboard focus on expansion");
  await page.keyboard.press("Space"); await fold.waitFor();
  check(await fold.evaluate(node => node === document.activeElement), "Disclosure lost keyboard focus on collapse");
  for (const width of [1440, 640]) {
    await page.setViewportSize({ width, height: 900 });
    const positions = await visual.locator('[data-visual-change="1"]').evaluateAll(nodes => nodes.map(node => { const r = node.getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width}; }));
    check(positions.length === 2 && (width === 640 ? positions[0].y < positions[1].y : Math.abs(positions[0].y - positions[1].y) < 2), 'Changed blocks lost correspondence');
    check(await visual.evaluate(root => Array.from(root.querySelectorAll('[data-visual-change="1"]')).every(node => {
      const range = document.createRange(); range.selectNodeContents(node);
      const marker = document.createRange(); marker.selectNodeContents(node.previousSibling);
      return marker.getBoundingClientRect().right < range.getBoundingClientRect().left;
    })), 'Deletion/addition markers must not overlap changed text');
    check(await visual.locator('.visual-snapshot-title').evaluateAll(nodes => nodes.every(node => (getComputedStyle(node).display === 'none') === (innerWidth <= 800))), 'Column headers must appear only in wide comparison');
    if (width === 640) {
      check(await visual.locator('[data-kind="context"][data-compare-row]').evaluateAll(nodes => nodes.filter(node => getComputedStyle(node).display !== 'none').every(node => node.dataset.compareSide === 'before')), 'Stacked unchanged context must appear once');
      check(await visual.locator('[data-compare-row]').evaluateAll(blocks => blocks.filter(block => block.dataset.kind !== 'context' && getComputedStyle(block).display !== 'none').every(block => {
        const label = block.closest('.visual-snapshot').querySelector(`[data-compare-label-row="${block.dataset.compareRow}"]`);
        if (!label || getComputedStyle(label).display === 'none') return false;
        const l = label.getBoundingClientRect(), b = block.getBoundingClientRect();
        return l.bottom <= b.top + 1 && b.top - l.bottom < 2 && Math.abs(l.left - b.left) < 1;
      })), 'Each stacked block needs its side label immediately above it');
    }
    if (screenshots) for (const theme of ['light','dark']) {
      await page.evaluate(async theme => (await import('/src/theme.ts')).applyTheme(theme,false), theme);
      await dialog().getByRole('button', { name: 'Next change', exact: true }).click();
      await page.evaluate(async () => (await import('/src/i18n.ts')).i18n.changeLanguage('ko'));
      await page.screenshot({ path: `tmp/pre-save-diff/visual-${width}-${theme}.png` });
      await page.evaluate(async () => (await import('/src/i18n.ts')).i18n.changeLanguage('en'));
    }
  }
  await page.setViewportSize({width:1440,height:900});
  await page.evaluate(async () => (await import('/src/theme.ts')).applyTheme('light',false));
  await dialog().getByRole('button', { name: 'Source', exact: true }).click();
  await expect.poll(() => instances.evaluate(editors => editors.every(editor => editor.isDestroyed))).toBe(true);
  await instances.dispose();
  await capture('comparison');
  await page.keyboard.press('Control+s');
  check((await read()).revision === disk.revision && (await read()).source === disk.source, 'Comparison or shortcut wrote disk');
  const afterRecords = JSON.stringify(await records());
  check(afterRecords === beforeRecords, `Comparison changed recovery records: ${beforeRecords} -> ${afterRecords}`);
  await close();
  check(await menu().evaluate(node => node === document.activeElement), 'Menu focus not restored');
  const after = await editor().evaluate(node => ({ document: node.editor.getJSON(), selection: node.editor.state.selection.toJSON(), undo: node.editor.can().undo() }));
  check(JSON.stringify(before) === JSON.stringify(after), 'Comparison changed editor, selection or history');
  await page.unroute(url, observe);
  await page.getByTestId('save').click();
  await page.locator('[data-testid="status"][data-operation="saved"]').waitFor();
  check((await read()).source === preview.markdown, 'Preview differs from real Save');
  const equation = editor().locator('[data-block="equation"]').first();
  await equation.hover(); await equation.getByRole('button', { name: 'Equation properties', exact: true }).click();
  await page.locator('[data-block="equation"][data-editing="true"]').getByTestId('equation-edit-source').click();
  await page.getByTestId('equation-latex').fill('x + 41');
  await compare();
  await dialog().getByText('0 changes', { exact: true }).waitFor();
  check(!(await dialog().innerText()).includes('x + 41'), 'Unapplied draft entered preview');
  await close();
  check(await page.getByTestId('equation-latex').inputValue() === 'x + 41', 'Comparison lost property draft');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await editor().evaluate(node => node.editor.commands.insertContentAt(1, 'Next edit. '));
  // Command center reuses the same command and captures the acknowledged Save checkpoint.
  await page.keyboard.press('Control+Slash');
  await page.getByRole('combobox').fill('> Changes before saving');
  await page.getByRole('option', { name: /Changes before saving/ }).click();
  await dialog().getByRole('button', { name: 'Source', exact: true }).click();
  await dialog().getByRole('region', { name: 'Source differences', exact: true }).waitFor();
  check(!(await dialog().innerText()).includes('The file changed outside Litzio.'), 'Acknowledged revision treated as external');
  await close();
  // A failed Visual request keeps the source comparison and does not touch the session.
  await page.route('**/api/document-compare', route => route.fulfill({ status: 503, json: { error: 'Preview refused by test.' } }), { times: 1 });
  await compare();
  await dialog().getByText('Visual unavailable: Preview refused by test.. Use Source comparison.', { exact: true }).waitFor();
  await dialog().getByRole('region', { name: 'Source differences', exact: true }).waitFor();
  await close();
  // A renderer path mismatch must not silently hide a changed block.
  await page.route('**/api/document-compare', async route => {
    const response = await route.fetch({ headers: { ...route.request().headers(), Connection: "close" } }); const body = await response.json();
    body.changes[0].before = [99999];
    await route.fulfill({ response, json: body });
  }, { times: 1 });
  await compare();
  await dialog().getByText(/Visual block cannot be mapped. Check Source comparison/).waitFor();
  await dialog().getByRole('region', { name: 'Source differences', exact: true }).waitFor();
  await dialog().getByRole('button', { name: 'Close', exact: true }).last().click();
  await dialog().waitFor({ state: 'detached' });
  // An opaque equation can parse natively but fail the Read NodeView preview.
  await page.route('**/api/document-source?recovery=1', async route => {
    const response = await route.fetch({ headers: { ...route.request().headers(), Connection: "close" } }); const body = await response.json();
    body.markdown += '\n\n```{math}\n\\unknowncommand{}\n```\n';
    await route.fulfill({ response, json: body });
  }, { times: 1 });
  await compare();
  await dialog().getByRole('region', { name: 'Source differences', exact: true }).waitFor();
  check((await dialog().innerText()).includes('Equation preview unavailable:'), 'NodeView failure lost its reason');
  check(await dialog().getByRole('button', { name: 'Visual', exact: true }).isDisabled(), 'Failed preview still offered Visual');
  await close();
  // Close while the request is held, then require the actual fetch to abort.
  let held;
  const hold = route => { held = route; };
  await page.route('**/api/document-compare', hold);
  await compare(); await expect.poll(() => !!held).toBe(true);
  const aborted = page.waitForEvent('requestfailed', { predicate: request => request.url().endsWith('/api/document-compare') });
  await close(); await held.continue().catch(() => {});
  check((await aborted).failure().errorText.includes('ERR_ABORTED'), 'Closing did not abort comparison request');
  await page.unroute('**/api/document-compare', hold);
  const external = await read();
  const target = external.document.blocks.find(block => block.block === 'paragraph');
  const written = await page.request.post(`${origin}/api/document`, { headers: { Origin: origin, Connection: "close" }, data: { path: file, revision: external.revision,
    base: { source: external.source }, paragraphs: [{ path: target.path, content: [{ kind: 'text', text: 'External version.' }] }] } });
  check(written.ok(), 'External write failed');
  await compare();
  await dialog().getByText('The file changed outside Litzio. Comparing with the current disk file; Save will still report a conflict.', { exact: true }).waitFor();
  await close();
  await page.getByTestId('save').click();
  await page.locator('[data-testid="status"][data-operation="save-conflict"]').waitFor();
  check((await read()).source.includes('External version.'), 'Comparison acknowledged external write');
  // Actual Core refusal keeps its structured location and gives no false empty diff.
  await editor().evaluate(node => { const e = node.editor; e.view.dispatch(e.state.tr.delete(1, e.state.doc.firstChild.nodeSize - 1)); });
  held = undefined;
  await page.route(url, hold);
  try {
    await compare();
    await expect.poll(() => !!held).toBe(true);
    await expectSteadyLayout(dialog(), async () => {
      await held.continue();
      await dialog().getByRole('alert').waitFor();
    });
  } finally { await page.unroute(url, hold); }
  check((await dialog().getByRole('alert').innerText()).includes('Block 1 (heading)'), 'Preview refusal lost Save location');
  check((await dialog().innerText()).includes('The file changed outside Litzio.'), 'Collection failure concealed external revision change');
  check(await dialog().getByRole('region', { name: 'Source differences' }).count() === 0, 'Refusal showed successful diff');
  await close(); await editor().evaluate(node => node.editor.commands.undo());
  removeTabFixture();
  await compare();
  await dialog().getByText('File missing. All content Save would write is shown as added.', { exact: true }).waitFor();
  await close();
  await openPath(page, [root, 'tmp', 'document-tabs', 'large-compare.md'].join(sep));
  await activeDocument(page).locator('.document-title-input').fill('Large comparison');
  let visualRequests = 0;
  page.on('request', request => { if (request.url().endsWith('/api/document-compare')) visualRequests++; });
  await compare();
  await dialog().getByRole('region', { name: 'Source differences' }).waitFor();
  await expect(dialog()).toContainText('Visual preview exceeds 1000 blocks');
  check(visualRequests === 0, `Oversized comparison made ${visualRequests} Visual requests`);
  await close();
  return { layouts, timing: { requestMs: responseReady - requestStarted, responseToTwoEditorsMs: twoEditorsReady - responseReady } };
}
