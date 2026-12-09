// Remembered tab order, recovery and focus after reopening the browser page.
async (page, { openPath, activeDocument, recoveryRecords, expect }) => {
  const check = (value, message) => { if (!value) throw new Error(message); };
  const origin = page.url().split('/').slice(0, 3).join('/');
  const loaded = await (await page.request.get(`${origin}/api/document`, { headers: { Connection: "close" } })).json();
  const sep = loaded.path.includes('\\') ? '\\' : '/';
  const root = loaded.path.split(sep).slice(0, -4).join(sep);
  const file = name => [root, 'tmp', 'document-tabs', name].join(sep);
  const a = file('technical-1.md'), b = file('technical-2.md');
  const editor = () => activeDocument(page).locator('.document-editor');
  const ready = () => page.locator('[data-testid="document-start"], [data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
  const read = async path => (await page.request.get(`${origin}/api/document?path=${encodeURIComponent(path)}`, { headers: { Connection: "close" } })).json();
  const activate = async name => {
    await page.getByRole('tab', {name:new RegExp(`^${name.replaceAll('.', '\\.')}(, Unsaved changes)?$`)}).click();
    await page.waitForFunction(name => document.querySelector('[data-testid="current-file"]')?.textContent === name, name);
    await expect(page).toHaveTitle(`${name} — Litzio`);
  };
  const memory = () => page.evaluate(() => JSON.parse(localStorage.getItem("litzio.openTabs.v2")));
  const flush = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.addInitScript(() => {
    window.tabMemoryWrites = 0;
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === "litzio.openTabs.v2") window.tabMemoryWrites++;
      return write.call(this,key,value);
    };
  });
  check(await page.getByRole('tablist', {name:'Documents', exact:true}).getByRole('tab').count() === 1, 'The startup document is not the first tab');
  await page.getByRole('button', {name:'Close technical-document.md',exact:true}).click();
  await page.getByTestId('document-start').waitFor();
  await expect(page).toHaveTitle('Litzio');
  await expect(page.locator('.top-bar-actions')).toHaveCount(0);
  check(await page.locator('.app-titlebar').evaluate(n=>n.offsetHeight) === 40 && await page.locator('.document-tab-row').evaluate(n=>n.offsetHeight) === 33, 'Empty start lost its two fixed shell rows');
  // Host task tabs share navigation but never become document recovery/restoration entries.
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  const settingsTab = page.getByRole('tab',{name:'Settings',exact:true});
  await expect(settingsTab).toBeFocused();
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  await expect(settingsTab).toHaveCount(1);
  await openPath(page, a);
  const docTab = page.getByRole('tab',{name:'technical-1.md',exact:true});
  await settingsTab.click();
  await settingsTab.press('ArrowRight');
  await expect(docTab).toHaveAttribute('aria-selected','true');
  await settingsTab.click();
  await settingsTab.click({button:'right'});
  await page.getByRole('menuitem',{name:'Open to the right',exact:true}).click();
  await expect(page.locator('.editor-group-headers > section')).toHaveCount(2);
  await expect(editor()).toHaveCount(0); // Settings owns keyboard focus, document stays visible.
  await expect(page.locator('[data-document-tab] .document-editor').filter({visible:true})).toHaveCount(1);
  await docTab.click();
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  await expect(settingsTab).toHaveCount(1);
  await expect(settingsTab).toHaveAttribute('aria-selected','true');
  await expect(settingsTab).toBeFocused();
  await settingsTab.press('Delete');
  await expect(settingsTab).toHaveCount(0);
  await expect(docTab).toHaveAttribute('aria-selected','true');
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  await flush();
  check(!(await memory()).paths.includes('settings'), 'Settings leaked into restored documents');
  await page.reload(); await ready();
  await expect(settingsTab).toHaveCount(0);
  await page.getByRole('button',{name:'Close technical-1.md',exact:true}).click();
  // Navigation memory restores order and active identity, without restoring editor state.
  await openPath(page, a);
  await page.setViewportSize({width:640,height:900});
  await page.getByRole('button',{name:'File actions',exact:true}).click();
  const widthMenu = page.getByRole('menuitemcheckbox',{name:'Wide document',exact:true});
  const wasWide = await widthMenu.getAttribute('aria-checked') === 'true';
  await widthMenu.click();
  check(await page.locator('.app-shell--wide').count() === (wasWide?0:1), 'Compact layout menu cannot toggle width on a document');
  await page.getByRole('button',{name:'File actions',exact:true}).click();
  await expect(widthMenu).toHaveAttribute('aria-checked',String(!wasWide));
  await widthMenu.click();
  await page.setViewportSize({width:1280,height:720});

  await openPath(page, b);
  await expect(page).toHaveTitle('technical-2.md — Litzio');
  await activate('technical-1.md');
  await page.reload(); await ready();
  check(await page.getByRole('tablist', {name:'Documents', exact:true}).getByRole('tab').count() === 2, 'Reload did not restore both open document tabs');
  check(JSON.stringify(await page.getByRole('tablist', {name:'Documents', exact:true}).getByRole('tab').locator('.document-tab-file').allTextContents()) === JSON.stringify(['technical-1.md','technical-2.md']), 'Reload changed the remembered tab order');
  check(await page.getByRole('tab',{name:'technical-1.md',exact:true}).getAttribute('aria-selected') === 'true', 'Reload did not restore the last active tab');
  check(JSON.stringify(await memory()) === JSON.stringify({paths:[a,b],activePath:a}), 'Navigation memory contains more than paths, order and active identity');
  await flush();
  check(await page.evaluate(() => window.tabMemoryWrites) === 0, 'Restoration rewrote tab memory');

  // Undo to the acknowledged snapshot and Reload in the same browser turn. Waiting for
  // record deletion here would hide #409 rather than verify navigation/recovery integration.
  await editor().evaluate(n => n.editor.commands.insertContentAt(1,'Undo before immediate Reload. '));
  await expect.poll(async () => (await recoveryRecords(page)).some(record => record.path === a &&
    record.recoveryText.includes('Undo before immediate Reload.'))).toBe(true);
  const navigated = page.waitForEvent('framenavigated',frame => frame === page.mainFrame());
  await editor().evaluate(n => { n.editor.commands.undo(); location.reload(); });
  await navigated; await ready();
  check(!await page.getByTestId('recovery-prompt').count(), 'Undo to saved content proposed obsolete recovery after immediate Reload');
  check(JSON.stringify(await page.getByRole('tablist', {name:'Documents', exact:true}).getByRole('tab').locator('.document-tab-file').allTextContents()) === JSON.stringify(['technical-1.md','technical-2.md']),
    'Undo to saved content prevented remembered tab restoration');
  check(!(await editor().innerText()).includes('Undo before immediate Reload.'), 'Reload brought back the undone edit');

  // Browser-tab close uses the same clean transition; keep this profile/origin and reopen.
  let closing = await page.context().newPage();
  try {
    await closing.goto(origin);
    await closing.locator('[data-testid="document-start"], [data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
    await activeDocument(closing).locator('.document-editor').evaluate(n => n.editor.commands.insertContentAt(1,'Undo before browser close. '));
    await expect.poll(async () => (await recoveryRecords(closing)).some(record => record.path === a &&
      record.recoveryText.includes('Undo before browser close.'))).toBe(true);
    await activeDocument(closing).locator('.document-editor').evaluate(n => n.editor.commands.undo());
    await closing.close();
    closing = await page.context().newPage();
    await closing.goto(origin);
    await closing.locator('[data-testid="document-start"], [data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
    check(!await closing.getByTestId('recovery-prompt').count() && await closing.getByRole('tablist', {name:'Documents', exact:true}).getByRole('tab').count() === 2,
      'Clean Undo followed by browser-tab close proposed obsolete recovery');

    // Undo that leaves real applied work must retain the record and its disk checkpoint.
    const diskBefore = await read(a);
    await activeDocument(closing).locator('.document-editor').evaluate(n => {
      n.editor.commands.insertContentAt(1,'Remaining unsaved work. ');
      n.editor.commands.insertContentAt(n.editor.state.doc.content.size,{type:'paragraph',content:[{type:'text',text:'Undo only this last block.'}]});
    });
    await expect.poll(async () => (await recoveryRecords(closing)).some(record => record.path === a &&
      record.recoveryText.includes('Undo only this last block.'))).toBe(true);
    const partialNavigation = closing.waitForEvent('framenavigated',frame => frame === closing.mainFrame());
    const partial = await activeDocument(closing).locator('.document-editor').evaluate(n => {
      n.editor.commands.undo();
      const partial = n.editor.getText().includes('Remaining unsaved work.') && !n.editor.getText().includes('Undo only this last block.');
      location.reload(); return partial;
    });
    await partialNavigation;
    await closing.locator('[data-testid="document-start"], [data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
    check(partial, 'The partial Undo fixture did not leave unsaved content');
    check(await closing.getByTestId('recovery-prompt').isVisible(), 'Partial Undo suppressed real unsaved recovery');
    check((await recoveryRecords(closing)).some(record => record.path === a && record.recoveryText.includes('Remaining unsaved work.')),
      'Partial Undo deleted the unsaved record');
    check((await read(a)).revision === diskBefore.revision, 'Undo/recovery rewrote the disk file');
    await closing.getByRole('button',{name:'Delete record',exact:true}).click();
    await closing.getByRole('dialog',{name:'Delete recovery record?',exact:true}).getByRole('button',{name:'Delete record',exact:true}).click();
    await closing.getByTestId('recovery-prompt').waitFor({state:'hidden'});
  } finally { await closing.close(); }

  // Restored sessions use the shared command-center dismissal/final-focus path (#392).
  for (const name of ['technical-2.md','technical-1.md']) {
    await page.keyboard.press('Control+Slash');
    const center = page.getByRole('dialog',{name:'Command center',exact:true});
    await center.getByRole('combobox').fill(name);
    const match = center.getByRole('option',{name,exact:true});
    check(await match.count() === 1 && (await match.innerText()).includes('Opened tab'), 'Restored tab was missing, duplicated or shown as an unopened file');
    await page.keyboard.press('Enter');
    await center.waitFor({state:'detached'});
    await page.waitForFunction(name => document.querySelector('[data-testid="current-file"]')?.textContent === name &&
      document.querySelector('[data-document-tab][data-active="true"] .document-editor')?.editor.view.hasFocus(),name);
  }

  return { navigationMemory: true, recoveryAfterUndo: true, restoredTabFocus: true };
}
