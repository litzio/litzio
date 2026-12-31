async (page, { expectChildErrors, changeFolderContents, folderAliasRoot, openDocument, openFolderPicker, screenshots = false, fileActionsRoot, expect, recoveryRecords, activeDocument, enableFolderTrash, waitForExplorerLayout, clickAndWaitForPageClose } = {}) => {
  const origin = page.url().split('/').slice(0, 3).join('/');
  const root = fileActionsRoot;
  const sep = root.includes('\\') ? '\\' : '/';
  const file = name => root + sep + name;
  const row = name => page.getByRole('treeitem', {name, exact:true});
  const dialog = page.getByRole('dialog');
  const menu = page.getByRole('menu');
  const fileName = page.getByTestId('sidebar').getByRole('textbox', {name:'File name', exact:true, includeHidden:true});
  const rename = () => page.getByRole('menuitem', {name:'Rename…', exact:true});
  const setLanguage = language => page.evaluate(async language => {
    await (await import('/src/i18n.ts')).i18n.changeLanguage(language);
    await document.fonts.ready;
  }, language);
  const captureViewport = async width => {
    await page.setViewportSize({width, height:900});
    await waitForExplorerLayout(page);
    const expand = page.getByRole('button', {name:'탐색기 펼치기', exact:true});
    if (await expand.isVisible()) await expand.click();
  };
  const cancel = async () => { await dialog.getByRole('button', {name:'Cancel', exact:true}).click(); await dialog.waitFor({state:'hidden'}); };
  const closeFolder = async folder => {
    const section = page.locator(`[data-testid="folder"][data-root=${JSON.stringify(folder)}]`);
    await section.getByRole('button',{name:'More actions',exact:true}).click();
    await page.getByRole('menuitem',{name:'Close folder',exact:true}).click();
    await section.waitFor({state:'hidden'});
  };
  const context = async (name, action) => {
    await row(name).click({button:'right'});
    await page.getByRole('menuitem', {name:action, exact:true}).click();
    if (action === 'Rename…') await expect(fileName).toBeFocused();
    else await dialog.waitFor();
  };
  // A failure the Host reports after the confirmation closed: one notification that names the item.
  const deleteFailed = async (name, reason) => {
    const failure = page.locator('.notification-auto li').filter({has:page.getByTestId('delete-error')});
    await expect(failure).toHaveCount(1);
    await expect(failure).toContainText(name);
    await expect(failure).toContainText(reason);
    await expect(row(name)).toBeVisible();
    await expect(row(name)).not.toHaveAttribute('aria-busy');
    await failure.getByRole('button',{name:'Dismiss error',exact:true}).click();
    await expect(failure).toHaveCount(0);
  };
  const deleting = async name => {
    await expect(dialog).toHaveCount(0);
    await expect(row(name)).toHaveAttribute('aria-busy','true');
    await expect(row(name)).toHaveAccessibleDescription('Deleting…');
  };
  /** Keeps the Host's deletion replies back; `reply` answers with `answer`, or lets the request through. */
  const holdDeletions = async url => {
    const held = [];
    const handler = async route => {
      const input = route.request().postDataJSON();
      if (route.request().method() === 'PATCH' || input.checkOnly) return route.fallback();
      await new Promise(resolve => held.push({path:input.path, async reply(answer) {
        if (answer) await route.fulfill(answer); else await route.fallback();
        resolve();
      }}));
    };
    await page.route(url, handler);
    return {held, async stop() { for (const item of held) await item.reply({status:400,json:{error:'Unused'}}).catch(() => {}); await page.unroute(url, handler); }};
  };
  const closeBlocked = () => page.evaluate(() => {
    const event = new Event('beforeunload',{cancelable:true}); window.dispatchEvent(event); return event.defaultPrevented;
  });
  const focusedRow = () => page.evaluate(() => document.activeElement?.closest('[role="treeitem"]')?.getAttribute('data-path') ?? null);
  await openFolderPicker(page);
  await page.getByTestId('folder-path').fill(root + sep);
  await page.getByTestId('folder-open').click(); await row('a.md').waitFor();
  // Only an explicit permanent capability permits permanent deletion.
  await context('a.md', 'Delete file…');
  await expect(dialog).toContainText('Delete file permanently?');
  const unavailable = route => route.fulfill({json:{fileDeletion:'unavailable'}});
  await page.route('**/api/host-capabilities', unavailable);
  const refresh = () => page.evaluate(async () => (await import('/src/host-client.ts')).hostConnection.connect(undefined, true));
  await refresh();
  await expect(dialog).toContainText('The Host trash is unavailable.');
  await expect(dialog.getByRole('button',{name:'Move to Trash'})).toBeDisabled();
  await cancel();
  await row('a.md').click({button:'right'});
  const remove = page.getByRole('menuitem',{name:'Delete file…',exact:true});
  await expect(remove).toHaveAttribute('aria-disabled','true');
  await page.keyboard.press('End');
  await expect(remove).toBeFocused();
  await expect(page.getByText('The Host trash is unavailable.',{exact:true})).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape'); await menu.waitFor({state:'hidden'});
  await page.unroute('**/api/host-capabilities', unavailable);
  await refresh();

  // Folder deletion has no permanent fallback on a Vite Host.
  await row('trash-target').click({button:'right'});
  const folderDelete = page.getByRole('menuitem', {name:'Delete folder…',exact:true});
  // Vite has no OS reveal action, so the optional opening group is empty.
  const folderMenuRows = await menu.locator('[role="menuitem"], [role="separator"]').evaluateAll(rows =>
    rows.map(row => row.getAttribute('role') === 'separator' ? '|' : row.textContent.trim()));
  expect(folderMenuRows).toEqual(['New document…', 'New folder…', '|', 'Copy path', 'Copy relative path', '|', 'Delete folder…']);
  await expect(folderDelete).toHaveAttribute('aria-disabled','true');
  await folderDelete.hover();
  await expect(page.getByText('Folder deletion requires OS Trash. This Host does not provide it.',{exact:true})).toContainText('requires OS Trash');
  await folderDelete.focus();
  await expect(page.getByText('Folder deletion requires OS Trash. This Host does not provide it.',{exact:true})).toContainText('requires OS Trash');
  await page.keyboard.press('Escape');
  await expect(page.getByText('Folder deletion requires OS Trash. This Host does not provide it.',{exact:true})).toBeHidden();
  await page.keyboard.press('Escape'); await menu.waitFor({state:'hidden'});
  await enableFolderTrash();
  // A recovery and a window handoff both initialize a tab from a snapshot.
  {
    const folder = 'trash-recovery';
    const path = [root,folder,'restored.md'].join(sep);
    const records = async () => (await recoveryRecords(page)).filter(record => record.path === path);
    const paragraph = activeDocument(page).locator('.document-editor p').first();
    const edit = async text => {
      await paragraph.click();
      await page.keyboard.press('End');
      await page.keyboard.type(text,{delay:95});
      await expect.poll(async () => (await records()).some(record => record.recoveryText.includes(text))).toBe(true);
    };
    const save = async () => {
      await paragraph.click();
      await page.keyboard.press('Control+s');
      await expect(page.getByRole('tab',{name:'restored.md',exact:true})).toBeVisible();
      await expect.poll(records).toHaveLength(0);
    };
    let moves = 0;
    const track = request => {
      if (request.url().endsWith('/api/folder-trash') && !request.postDataJSON().checkOnly) moves++;
    };
    const move = dialog.getByRole('button',{name:'Move to Trash',exact:true});
    const refused = async () => {
      await context(folder,'Delete folder…');
      await move.click();
      await expect(move).toHaveAccessibleDescription('Save these documents before moving the folder to Trash: restored.md');
      await cancel();
      expect(moves).toBe(0);
      expect(await records()).toHaveLength(1);
    };
    await row(folder).click();
    await row('restored.md').click();
    await expect(paragraph).toHaveText('Keep my work.');
    await edit(' Recovered.');
    await page.reload();
    await page.getByTestId('recovery-prompt').getByRole('button',{name:'Restore work',exact:true}).click();
    await expect(paragraph).toContainText('Recovered.');
    page.on('request',track);
    await refused();
    await save();
    await edit(' Again.');
    await refused();
    await save();
    if (await row(folder).getAttribute('aria-expanded') !== 'true') await row(folder).click();
    await row('returned.md').click();
    const returned = window => window.getByRole('tab',{name:'returned.md',exact:true});
    await returned(page).click({button:'right'});
    const popup = page.waitForEvent('popup');
    await page.getByRole('menuitem',{name:'Move to new window',exact:true}).click();
    const child = await popup;
    try {
      await expect(returned(page)).toHaveCount(0);
      await returned(child).click({button:'right'});
      await clickAndWaitForPageClose(child.getByRole('menuitem',{name:'Return to main window',exact:true}));
    } finally { if (!child.isClosed()) await child.close(); }
    await expect(returned(page)).toBeVisible();
    await context(folder,'Delete folder…');
    await move.click();
    await expect(dialog).toHaveCount(0);
    await expect(row(folder)).toHaveCount(0);
    expect(moves).toBe(1);
    page.off('request',track);
    await expect(returned(page)).toHaveCount(0);
    await expect(page.getByRole('tab',{name:/^restored\.md/})).toHaveCount(0);
  }
  await row('trash-target').getByRole('button', {name:'More actions for trash-target',exact:true}).click();
  await page.getByRole('menuitem', {name:'Delete folder…',exact:true}).click();
  await expect(dialog).toContainText('Files: 2');
  await expect(dialog).toContainText('trash-reference.md');
  await expect(dialog).toContainText('Only saved documents under the parent folder');
  await expect(dialog.getByRole('button',{name:'Cancel',exact:true})).toBeFocused();
  await cancel();
  // A large folder takes a while to check: the move waits, and Cancel also drops the Host request.
  const unanswered = () => {};
  await page.route('**/api/folder-trash', unanswered);
  const dropped = page.waitForEvent('requestfailed', request => request.url().endsWith('/api/folder-trash'));
  await context('trash-target','Delete folder…');
  await expect(dialog).toContainText('Checking folder contents…');
  await expect(dialog.getByRole('button',{name:'Move to Trash',exact:true})).toBeDisabled();
  await cancel(); await dropped;
  await page.unroute('**/api/folder-trash', unanswered);
  await context('trash-target','Delete folder…');
  await expect(dialog.getByRole('button',{name:'Move to Trash',exact:true})).toBeEnabled();
  changeFolderContents();
  await dialog.getByRole('button',{name:'Move to Trash',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  await deleteFailed('trash-target','Check it, then delete it again.');
  const physical = [root, 'trash-target', 'inside.md'].join(sep);
  const recentPaths = () => page.evaluate(() => JSON.parse(localStorage.getItem("litzio.recentDocuments.v1") ?? "[]")
    .filter(entry => entry.path.endsWith("inside.md")).map(entry => entry.path));
  await openDocument(page, physical);
  await expect.poll(recentPaths).toEqual([physical]);
  await page.getByRole('button',{name:'Close inside.md',exact:true}).click();
  await expect(page.getByRole('tab',{name:'inside.md',exact:true})).toHaveCount(0);
  // The document is physically in trash-target, but its opened path passes through a junction/symlink.
  // Close the ancestor first: overlapping roots absorb descendants, whose symlink rows are hidden.
  await closeFolder(root);
  const openedAlias = sep === '\\' ? folderAliasRoot.toLowerCase() : folderAliasRoot;
  await openDocument(page, openedAlias + sep + 'inside.md');
  await expect(page.getByTestId('current-file')).toHaveText('inside.md');
  const toRecover = activeDocument(page).locator('.document-editor p').first();
  await toRecover.click(); await page.keyboard.press('End'); await page.keyboard.type(' Recovered alias edit.');
  await expect(page.getByRole('tab',{name:'inside.md, Unsaved changes',exact:true})).toBeVisible();
  await expect.poll(async () => (await recoveryRecords(page)).some(record => record.path.endsWith(sep+'inside.md') && record.recoveryText.includes('Recovered alias edit.'))).toBe(true);
  await expect.poll(recentPaths).toEqual([physical]);
  await page.reload();
  const recovery = page.getByTestId('recovery-prompt');
  await recovery.getByRole('button',{name:'Restore work',exact:true}).click();
  await expect(activeDocument(page).locator('.document-editor')).toContainText('Recovered alias edit.');
  const lastOpen = () => page.evaluate(() => JSON.parse(localStorage.getItem("litzio.recentDocuments.v1"))
    .find(entry => entry.path.endsWith("inside.md")).openedAt);
  const beforeReopen = await lastOpen();
  await row('inside.md').click();
  await expect.poll(lastOpen).toBeGreaterThan(beforeReopen);
  expect(await recentPaths()).toEqual([physical]);
  await expect(activeDocument(page).locator('.document-editor')).toContainText('Recovered alias edit.');
  // Finish the recovery case before testing deletion with an ordinary open document.
  await page.getByRole('button',{name:'Close inside.md',exact:true}).click();
  await page.getByRole('button',{name:"Don't save",exact:true}).click();
  await expect(page.getByRole('tab',{name:/^inside\.md/})).toHaveCount(0);
  await row('inside.md').click();
  await closeFolder(openedAlias);
  await expect.poll(recentPaths).toEqual([physical]);
  await openFolderPicker(page);
  await page.getByTestId('folder-path').fill(root);
  await page.getByTestId('folder-open').click();
  await expect(row('trash-target')).toBeVisible();
  await expect(page.getByTestId('current-file')).toHaveText('inside.md');
  const inside = activeDocument(page).locator('.document-editor p').first();
  await inside.click(); await page.keyboard.press('End'); await page.keyboard.type(' Unsaved folder work.');
  await expect(page.getByRole('tab',{name:'inside.md, Unsaved changes',exact:true})).toBeVisible();
  await expect.poll(async () => (await recoveryRecords(page)).some(record => record.path.endsWith(sep+'inside.md'))).toBe(true);
  await context('trash-target','Delete folder…');
  await dialog.getByRole('button',{name:'Move to Trash',exact:true}).click();
  // Only the Host's filesystem knows that the alias leads into this folder.
  await dialog.waitFor({state:'hidden'});
  await deleteFailed('trash-target',/Save these documents.*inside\.md/);
  await activeDocument(page).locator('.document-editor p').first().click();
  await page.keyboard.press('Control+s');
  await expect(page.getByRole('tab',{name:'inside.md',exact:true})).toBeVisible();
  // The tab turns clean when the editor accepts the save; opening waits until its follow-up work
  // ends, which the status shows as Saved.
  await page.locator('[data-testid="status"][data-operation="saved"]').waitFor({state:'attached'});
  const recentInside = () => page.evaluate(() => JSON.parse(localStorage.getItem("litzio.recentDocuments.v1") ?? "[]")
    .find(entry => entry.path.endsWith("inside.md")));
  await expect.poll(async () => (await recentInside())?.savedAt).toBeGreaterThan(0);
  expect(await recentPaths()).toEqual([physical]);
  if (screenshots) {
    await setLanguage('ko');
    for (const width of [1440,640]) {
      await captureViewport(width);
      if (await page.locator('html').getAttribute('data-theme') !== 'dark') await page.getByRole('button',{name:/^색상 모드:/}).click();
      await row('trash-target').click({button:'right'});
      await expect(page.getByRole('menuitem',{name:'폴더 삭제…',exact:true})).toBeVisible();
      await page.screenshot({path:`tmp/file-actions-evidence/after-menu-${width}-ko-dark.png`,mask:[page.locator('.sidebar-folder-name'),page.locator('.activity-bar-status')]});
      await page.getByRole('menuitem',{name:'폴더 삭제…',exact:true}).click();
      await expect(dialog).toContainText('파일 2개');
      await page.screenshot({path:`tmp/file-actions-evidence/folder-trash-${width}-ko-dark.png`,mask:[page.locator('.sidebar-folder-name'),page.locator('.activity-bar-status')]});
      await dialog.getByRole('button',{name:'취소',exact:true}).click(); await dialog.waitFor({state:'hidden'});
    }
    await captureViewport(1440);
    await setLanguage('en');
  }
  // A viewer keeps its tab identity and state across Explorer operations.
  const viewerTab = name => page.getByRole('tab',{name,exact:true});
  const renameViewer = async (from, stem, to) => {
    await context(from,'Rename…');
    await fileName.fill(stem);
    await fileName.press('Enter');
    await expect(row(to)).toBeVisible();
    await expect(viewerTab(to), `${to}: tab selected after rename`).toHaveAttribute('aria-selected','true');
    await expect(viewerTab(from)).toHaveCount(0);
  };
  const pdf = page.locator('.pdf-viewer');
  const number = pdf.getByRole('spinbutton',{name:'Page'});
  // Listen before the action, including when the response beats the tab assertion.
  const preview = (name, timeout) => page.waitForResponse(response => {
    const [url, query] = response.url().split('?');
    return url === origin+'/api/file-preview' && response.request().method() === 'GET' &&
      query?.split('&').some(part => part.startsWith('path=') &&
        decodeURIComponent(part.slice(5).replaceAll('+',' ')) === file(name));
  }, {timeout}).then(response => response.ok() || response.status(), () => 'no response');
  const expectPdfPage = async (name, response, layer, deadline) => {
    expect(await response, `${name}: preview GET response`).toBe(true);
    // Page readiness and text share the original text assertion's five seconds.
    const end = deadline ?? Date.now() + 5000;
    await expect(number, `${name}: Page input enabled`).toBeEnabled({timeout:Math.max(1,end-Date.now())});
    await expect(layer, `${name}: selectable text displayed`).toContainText('Selectable PDF text',{timeout:Math.max(1,end-Date.now())});
  };
  const opened = preview('reading.pdf',5000);
  await row('reading.pdf').click();
  const deadline = Date.now() + 5000;
  await expect(viewerTab('reading.pdf'), 'reading.pdf: tab selected').toHaveAttribute('aria-selected','true');
  await expectPdfPage('reading.pdf',opened,pdf.locator('.textLayer').first(),deadline);
  await pdf.getByRole('button',{name:'Zoom in',exact:true}).click();
  const zoom = await pdf.getByText(/^[0-9]+%$/).innerText();
  await number.fill('2');
  await number.press('Enter');
  await expect(number).toHaveValue('2');
  const reloaded = preview('Reading.pdf');
  await renameViewer('reading.pdf','Reading','Reading.pdf');
  await expectPdfPage('Reading.pdf',reloaded,pdf.locator('.textLayer').last());
  await expect(number).toHaveValue('2');
  await expect(pdf.getByText(zoom,{exact:true})).toBeVisible();

  await row('sheet.html').click();
  await expect(page.frameLocator('iframe[title="sheet.html"]').getByText('Test HTML')).toBeVisible();
  await renameViewer('sheet.html','result','result.html');
  await expect(page.frameLocator('iframe[title="result.html"]').getByText('Test HTML')).toBeVisible();
  await context('other.html','Rename…');
  await fileName.fill('sheet');
  await fileName.press('Enter');
  await row('sheet.html').click();
  await expect(page.frameLocator('iframe[title="sheet.html"]').getByText('Other HTML')).toBeVisible();
  await row('result.html').click();
  await expect(viewerTab('result.html')).toHaveAttribute('aria-selected','true');
  await expect(viewerTab('result.html')).toHaveCount(1);
  await context('result.html','Delete file…');
  await dialog.getByRole('button',{name:'Move to Trash',exact:true}).click();
  await expect(viewerTab('result.html')).toHaveCount(0);

  // Hold an old-path progress reply until the new path is already serving measurements.
  let release, waiting;
  const held = new Promise(resolve => { release = resolve; });
  const polling = new Promise(resolve => { waiting = resolve; });
  let first = true;
  const partial = async route => {
    const request = route.request().postDataJSON();
    if (request.action !== 'info' || !request.path.endsWith('plot.csv')) return route.continue();
    const response = await route.fetch();
    const json = await response.json();
    if (first) {
      first = false;
      json.conversion.state = 'partial';
    } else {
      waiting();
      await held;
      json.receipt.revision = 'obsolete';
    }
    await route.fulfill({response,json});
  };
  await page.route('**/api/timeseries',partial);
  await page.route('**/api/plugin-screens', route => route.fulfill({json:{
    screens:[{plugin:'fixture.plot',id:'main',title:'Plot',entry:'screen.jsx',primary:true,codeRevision:'1',
      fileActions:[{id:'plot',label:'Plot signals',extensions:['.csv'],screenId:'main',icon:'FileText',openByDefault:false}]}],
    receipt:{outcome:'success'},
  }}));
  await row('plot.csv').click();
  const voltage = page.getByRole('row',{name:/Voltage/}).getByRole('cell');
  await expect(voltage).toHaveText(['2.6','3.4','0.8','1','1','1','1']);
  await page.getByRole('button',{name:'Add graph'}).click();
  await page.getByRole('checkbox',{name:'Current',exact:true}).check();
  const current = page.getByRole('row',{name:/Current/}).getByRole('cell');
  await expect(current).toHaveText(['3.6','4.4','0.8','2','2','2','2']);
  await polling;
  // Only the original progress reply should stay pending while we reopen the file.
  await page.unroute('**/api/timeseries',partial);
  const plotAction = async () => {
    await page.getByRole('button',{name:'File actions',exact:true}).click();
    await expect(page.getByRole('menuitem',{name:'Plot signals',exact:true})).toBeVisible();
    await page.keyboard.press('Escape');
  };
  await plotAction();
  await page.evaluate(async () => (await import('/src/host-client.ts')).setDesktopHost('/'));
  await viewerTab('Reading.pdf').click();
  await row('plot.csv').click();
  await expect(viewerTab('plot.csv')).toHaveAttribute('aria-selected','true');
  await expect(viewerTab('plot.csv')).toHaveCount(1);
  await plotAction();
  await page.unroute('**/api/plugin-screens');
  await renameViewer('plot.csv','trace','trace.csv');
  await expect(current).toHaveText(['3.6','4.4','0.8','2','2','2','2']);
  release();
  await row('trace.csv').dragTo(row('trash-target'));
  await expect(row('trash-target')).toHaveAttribute('aria-expanded','true');
  await expect(page.getByLabel('Graph 2',{exact:true})).toBeVisible();
  await expect(current).toHaveText(['3.6','4.4','0.8','2','2','2','2']);
  // While the Host moves a folder, only that folder and its tabs wait.
  {
    await expect.poll(closeBlocked).toBe(false);
    const folders = await holdDeletions('**/api/folder-trash');
    try {
      await context('trash-target','Delete folder…');
      await dialog.getByRole('button',{name:'Move to Trash',exact:true}).click();
      await deleting('trash-target');
      await expect(row('trash-target').getByRole('button',{name:'More actions for trash-target',exact:true})).toBeDisabled();
      await expect(row('inside.md')).toHaveAttribute('aria-disabled','true');
      expect(await focusedRow()).toBe(await page.getByRole('treeitem').evaluateAll(rows => {
        const last = rows.findLastIndex(item => /[\\/]trash-target(?:[\\/]|$)/.test(item.dataset.path));
        return rows[last + 1].dataset.path;
      }));
      await expect.poll(closeBlocked).toBe(true);
      // Neither the row nor another way in opens a file of that folder.
      await viewerTab('Reading.pdf').click();
      await row('inside.md').click({force:true});
      await expect(viewerTab('Reading.pdf')).toHaveAttribute('aria-selected','true');
      await viewerTab('trace.csv').click();
      await page.getByRole('button',{name:'Close trace.csv',exact:true}).click();
      await expect(viewerTab('trace.csv')).toHaveCount(0);
      await page.getByRole('button',{name:'Find documents and commands',exact:true}).click();
      const center = page.getByRole('dialog',{name:'Command center',exact:true});
      await center.getByRole('combobox').fill('> Reopen closed tab');
      await center.getByRole('option',{name:'Reopen closed tab',exact:true}).click();
      const refused = page.locator('.notification-auto li').filter({hasText:'Wait for the current file operation to finish.'});
      await expect(refused).toHaveCount(1);
      await expect(viewerTab('trace.csv')).toHaveCount(0);
      await refused.getByRole('button',{name:'Dismiss error',exact:true}).click();
      await expect(refused).toHaveCount(0);
      expect(folders.held).toHaveLength(1);
      await folders.held[0].reply({status:400,json:{error:'Fixture folder failure'}});
      await deleteFailed('trash-target','Fixture folder failure');
      await expect(row('inside.md')).not.toHaveAttribute('aria-disabled');
      await expect.poll(closeBlocked).toBe(false);
      // The same file opens again once the folder stays.
      await row('trace.csv').click();
      await expect(viewerTab('trace.csv')).toHaveAttribute('aria-selected','true');
    } finally { await folders.stop(); }
  }
  await context('trash-target','Delete folder…');
  await dialog.getByRole('button',{name:'Move to Trash',exact:true}).click(); await dialog.waitFor({state:'hidden'});
  await expect(row('trash-target')).toHaveCount(0);
  await expect.poll(recentInside).toBeUndefined();
  await expect(viewerTab('trace.csv')).toHaveCount(0);
  await expect(viewerTab('Reading.pdf')).toBeVisible();
  await expect(page.getByRole('tab',{name:'inside.md',exact:true})).toHaveCount(0);
  await expect.poll(async () => (await recoveryRecords(page)).some(record => record.path.endsWith(sep+'inside.md'))).toBe(false);
  await page.unroute('**/api/host-capabilities');
  await page.reload();
  // Folder rows can appear before startup enables file actions.
  await page.locator('[data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
  await row('a.md').waitFor();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await row('a.md').click({button:'right'});
  await page.getByRole('menuitem', {name:'Copy path', exact:true}).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(file('a.md'));
  await row('a.md').click({button:'right'});
  await page.getByRole('menuitem', {name:'Copy relative path', exact:true}).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('a.md');
  await row('a.md').click();
  await expect(page.getByTestId('current-file')).toHaveText('a.md');
  if (screenshots) {
    if (await page.locator('html').getAttribute('data-theme') !== 'light')
      await page.getByRole('button',{name:/^Color mode:/}).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme','light');
    await setLanguage('ko');
    await row('a.md').click({button:'right'});
    await page.getByRole('menuitem',{name:'이름 변경…',exact:true}).click();
    const name = page.getByTestId('sidebar').getByRole('textbox',{name:'파일 이름',exact:true});
    await expect(name).toBeFocused();
    await page.mouse.move(1438, 2);
    await page.screenshot({path:'tmp/explorer-inline-2409/rename-1440-light.png'});
    await name.press('Escape');
    await setLanguage('en');
  }
  await page.getByRole('button', {name:'File actions', exact:true}).and(page.locator('[aria-haspopup="menu"]')).click();
  await page.getByRole('menuitem', {name:'Copy path', exact:true}).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(file('a.md'));
  if (screenshots) {
    await setLanguage('ko');
    for (const width of [1440, 640]) {
      await captureViewport(width);
      if (await page.locator('html').getAttribute('data-theme') !== 'dark')
        await page.getByRole('button', {name:/^색상 모드:/}).click();
      await row('a.md').click({button:'right'});
      await expect(page.getByRole('menuitem', {name:'상대 경로 복사', exact:true})).toBeVisible();
      // Mask Host addresses in evidence intended for public review.
      await page.screenshot({path:`tmp/file-actions-evidence/copy-path-${width}-ko-dark.png`, mask:[page.getByTestId('current-file'), page.locator('.sidebar-folder-name'), page.locator('.activity-bar-status')]});
      await page.keyboard.press('Escape'); await menu.waitFor({state:'hidden'});
    }
    await captureViewport(1440);
    await setLanguage('en');
  }
  const nativeMenu = locator => locator.evaluate(node => node.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true,cancelable:true})));
  // Child-folder product menus are covered by folder-navigation (#1064).
  expect(await nativeMenu(activeDocument(page))).toBe(true);
  await row('a.md').focus(); await row('a.md').press('Shift+F10'); await expect(rename()).toBeVisible();
  await menu.and(page.locator(':focus-within')).waitFor();
  await page.keyboard.press('Escape'); await menu.waitFor({state:'hidden'}); await expect(row('a.md')).toBeFocused();
  await row('a.md').press('ContextMenu'); await expect(rename()).toBeVisible();
  await menu.and(page.locator(':focus-within')).waitFor();
  await page.keyboard.press('Escape'); await menu.waitFor({state:'hidden'});
  const chooseTheme = async theme => {
    if (await page.locator('html').getAttribute('data-theme') !== theme)
      await page.getByRole('button',{name:/^Color mode:/}).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
  };
  const metadata = [];
  for (const width of [1440, 640]) {
    await page.setViewportSize({width, height:900});
    await waitForExplorerLayout(page);
    const expand = page.getByRole('button', {name:'Expand Explorer', exact:true});
    if (await expand.isVisible()) await expand.click();
    await chooseTheme(width === 640 ? 'dark' : 'light');
    await expect(page.locator('html')).toHaveAttribute('data-theme',width === 640 ? 'dark' : 'light');
    const target = await row('a.md').boundingBox();
    await row('b.md').click({button:'right'}); await rename().waitFor();
    // Real secondary-pointer input over another row while the first menu/backdrop is open.
    await page.mouse.click(target.x + 8, target.y + target.height / 2, {button:'right'});
    expect(await menu.count()).toBe(1);
    await rename().click();
    await expect(fileName).toBeFocused();
    await expect(fileName).toHaveValue('a.md');
    expect(await fileName.evaluate(node => {
      const input = node.getBoundingClientRect();
      const row = node.closest('li').getBoundingClientRect();
      return input.left > row.left && input.right < row.right && input.top >= row.top && input.bottom <= row.bottom;
    })).toBe(true);
    expect(await fileName.evaluate(input => [input.selectionStart, input.selectionEnd])).toEqual([0, 1]);
    await fileName.press('Home');
    await fileName.press('ArrowRight');
    await expect(fileName).toBeFocused();
    expect(await fileName.evaluate(input => input.selectionStart)).toBe(1);
    await fileName.press('Escape');
    await expect(row('a.md')).toBeFocused();
    await context('a.md', 'Rename…');
    await fileName.press('Enter');
    await expect(row('a.md')).toBeFocused();
    await context('a.md','Delete file…');
    if (screenshots) await page.screenshot({path:`tmp/file-actions-evidence/after-delete-${width}.png`});
    await expect(dialog.getByRole('button',{name:'Cancel',exact:true})).toBeFocused();
    expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    metadata.push(await page.evaluate(() => ({width:innerWidth,dpr:devicePixelRatio,zoom:visualViewport.scale,dark:matchMedia('(prefers-color-scheme:dark)').matches,font:getComputedStyle(document.body).fontFamily})));
    await cancel();
  }
  await page.setViewportSize({width:1440,height:900}); await chooseTheme('light');
  // Duplicate (#2237): the copy appears beside its file and begins inline Rename.
  if (screenshots) await setLanguage('ko');
  const label = screenshots ? {duplicate:'복제', hint:'저장된 내용으로 사본을 만듭니다.', fileName:'파일 이름'}
    : {duplicate:'Duplicate', hint:'Creates a copy from the saved content.', fileName:'File name'};
  const evidenceMask = [page.getByTestId('current-file'), page.locator('.sidebar-folder-name'), page.locator('.activity-bar-status')];
  await row('notes.txt').click({button:'right'});
  const duplicate = page.getByRole('menuitem',{name:label.duplicate,exact:true});
  await duplicate.hover();
  await expect(page.getByText(label.hint,{exact:true})).toBeVisible();
  if (screenshots) await page.screenshot({path:'tmp/file-actions-evidence/duplicate-menu-1440-ko-light.png', mask:evidenceMask});
  await duplicate.click();
  const copyName = page.getByTestId('sidebar').getByRole('textbox',{name:label.fileName,exact:true});
  await expect(copyName).toHaveValue('notes (사본).txt'); await expect(copyName).toBeFocused();
  if (screenshots) {
    await page.mouse.move(1438, 2);
    await page.screenshot({path:'tmp/explorer-inline-2409/duplicate-rename-1440-ko-light.png'});
  }
  await copyName.fill('notes-copy');
  await copyName.press('Enter');
  await expect(row('notes-copy.txt')).toBeFocused();
  await expect(row('notes.txt')).toBeVisible();
  if (screenshots) await setLanguage('en');
  await row('a.md').click(); await expect(page.getByTestId('current-file')).toHaveText('a.md');
  const paragraph = activeDocument(page).locator('.document-editor p').first();
  await paragraph.click(); await page.keyboard.press('End'); await page.keyboard.type(' Changed.');
  await expect(page.getByRole('tab',{name:'a.md, Unsaved changes',exact:true})).toBeVisible();
  await expect.poll(async () => (await recoveryRecords(page)).some(record => record.path === file('a.md'))).toBe(true);
  const editor = await activeDocument(page).locator(".tiptap").elementHandle();
  let reads = 0;
  const track = request => { if(request.method()==='GET' && request.url().startsWith(origin+'/api/document?')) reads++; };
  await page.keyboard.press('Control+Slash');
  await page.getByRole('combobox').fill('> This document’s tables');
  await page.getByRole('option',{name:'This document’s tables: wrap long text',exact:true}).click();
  page.on('request', track); await context('a.md','Rename…');
  await expectSteadyLayout(page.getByTestId('sidebar').getByRole('treeitem'), async () => {
    await fileName.fill('a/b');
    await fileName.press('Enter');
  });
  await expect(fileName).toHaveAccessibleDescription('Enter a valid file name without an extension or directory path.');
  await expect(fileName).toHaveValue('a/b');
  await fileName.fill('b');
  await fileName.press('Enter');
  await expect(fileName).toHaveAccessibleDescription(/already exists/);
  await expect(fileName).toHaveValue('b');
  await expect(fileName).toBeFocused();
  await expect(page.locator('.notification-center').getByText(/already exists/)).toHaveCount(0);
  await fileName.fill('renamed.MD');
  await fileName.press('Enter');
  await fileName.waitFor({state:'detached'}); await row('renamed.md').waitFor();
  await expect(activeDocument(page).getByTestId('document-editor')).toHaveAttribute('data-table-wrap','false');
  const rememberedWrap = await page.evaluate(()=>JSON.parse(localStorage.getItem("litzio.tableWrapDocuments.v2")));
  expect(rememberedWrap[file('a.md')]).toBeUndefined();
  expect(rememberedWrap[file('renamed.md')]).toBe(false);
  expect(reads).toBe(0); page.off('request',track);
  expect(await editor.evaluate(node => node === document.querySelector('[data-document-tab][data-active="true"] .tiptap'))).toBe(true);
  await expect(page.getByRole('tab',{name:'renamed.md, Unsaved changes',exact:true})).toBeVisible();
  const records = await recoveryRecords(page);
  expect(records.some(record => record.path === file('a.md'))).toBe(false);
  expect(records.some(record => record.path === file('renamed.md') && record.snapshot.file.path === record.path && record.recoveryText.includes('Changed.'))).toBe(true);
  await paragraph.click(); await page.keyboard.press('Control+z'); await expect(paragraph).toHaveText('Alpha.');
  await page.keyboard.press('Control+Shift+z'); await expect(paragraph).toContainText('Changed.');
  await page.getByTestId('save').click();
  await page.locator('[data-testid="status"][data-operation="saved"]').waitFor({state:'attached'});
  const saved = await (await page.request.get(origin+'/api/document?path='+encodeURIComponent(file('renamed.md')), { headers: { Connection: "close" } })).json();
  expect(saved.source).toContain('Changed.');
  // An inactive tab's dirty Figure caption blocks all writes, even though the image
  // path itself has not changed. The same dialog shows actionable save-first guidance.
  await row('ref.md').click(); await expect(page.getByTestId('current-file')).toHaveText('ref.md');
  const caption = () => activeDocument(page).getByTestId('figure-caption-content').first();
  await caption().click(); await page.keyboard.press('End'); await page.keyboard.type(' Applied edit.');
  await expect(page.getByRole('tab',{name:'ref.md, Unsaved changes',exact:true})).toBeVisible();
  await row('b.md').click(); await expect(page.getByTestId('current-file')).toHaveText('b.md');
  await context('diagram.svg','Rename…');
  await fileName.fill('updated');
  await fileName.press('Enter');
  await expect(page.getByRole('alert').filter({hasText:'ref.md'})).toBeVisible();
  await expect(fileName).toHaveAccessibleDescription(/Save these documents before renaming/);
  await fileName.press('Escape');
  expect((await (await page.request.get(origin+'/api/document?path='+encodeURIComponent(file('ref.md')), { headers: { Connection: "close" } })).json()).source).not.toContain('Applied edit.');
  await row('ref.md').click(); await expect(caption()).toContainText('Applied edit.');
  await page.getByTestId('save').click(); await page.locator('[data-testid="status"][data-operation="saved"]').waitFor({state:'attached'});
  const editFigure = activeDocument(page).getByRole('button',{name:'Figure properties',exact:true});
  await editFigure.locator('xpath=ancestor::*[@data-block][1]').hover({position:{x:4,y:4}}); await editFigure.click();
  await page.getByRole('textbox',{name:'Alt text',exact:true}).fill('Unapplied alt');
  await row('b.md').focus(); await row('b.md').press('Enter'); await expect(page.getByTestId('current-file')).toHaveText('b.md');
  await context('diagram.svg','Rename…');
  await fileName.fill('updated');
  await fileName.press('Enter');
  await expect(fileName).toHaveAccessibleDescription(/Save these documents before renaming the image: ref\.md$/);
  await fileName.press('Escape'); await row('ref.md').focus(); await row('ref.md').press('Enter');
  await expect(page.getByRole('textbox',{name:'Alt text',exact:true})).toHaveValue('Unapplied alt');
  await page.getByTestId('figure-alt').press('Escape');
  await page.getByTestId('figure-editor').waitFor({state:'detached'});
  await row('second-ref.md').click(); await expect(page.getByTestId('current-file')).toHaveText('second-ref.md');
  await page.getByRole('button',{name:'Source',exact:true}).click();
  await expect(activeDocument(page).getByTestId('source-view')).toBeVisible();
  const other = await page.context().newPage();
  try {
    await other.goto(origin+'/?path='+encodeURIComponent(file('ref.md')));
    await expect(other.getByTestId('current-file')).toHaveText('ref.md');
    await activeDocument(other).getByTestId('figure-caption-content').first().click();
    await other.keyboard.press('End'); await other.keyboard.type(' Other window.');
    await context('diagram.svg','Rename…');
    await fileName.fill('updated');
    await fileName.press('Enter');
    // #2662: the image's folder is checked by default; a wider folder holding the image can be chosen for this rename.
    const review = page.getByRole('dialog',{name:'Update image references?'});
    const listed = review.getByTestId('image-rename-documents').getByRole('listitem');
    const folderChoice = review.getByTestId('image-rename-folder');
    await expect(folderChoice).toHaveValue(root);
    await expect(listed).toHaveText(['ref.md', 'second-ref.md', /^nested[\\/]ref\.md$/]);
    await expect(review.getByRole('button',{name:'Cancel'})).toBeFocused();
    const wider = root.slice(0, root.lastIndexOf(sep));
    await folderChoice.selectOption(wider);
    await expect(listed).toHaveText([/^file-actions[\\/]ref\.md$/, /^file-actions[\\/]second-ref\.md$/, /^file-actions[\\/]nested[\\/]ref\.md$/]);
    await expect(review.getByTestId('image-rename-scope')).toContainText(wider.slice(wider.lastIndexOf(sep) + 1));
    if (screenshots) {
      const theme = await page.locator('html').getAttribute('data-theme');
      await setLanguage('ko');
      await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
      await page.screenshot({path:'tmp/image-rename-scope-2662/review-1440-ko-light.png', mask:evidenceMask});
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
      await page.screenshot({path:'tmp/image-rename-scope-2662/review-1440-ko-dark.png', mask:evidenceMask});
      await setLanguage('en'); await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
    }
    await review.getByRole('button',{name:'Rename and update'}).click();
    await expect(fileName).toHaveCount(0);
    expect(await activeDocument(page).getByTestId('source-view').count()).toBe(0);
    // Direct state after the operation: no polling/reload may mask a stale open tab.
    for (const name of ['ref.md','second-ref.md']) {
      const panel = await page.getByRole('tab',{name,exact:true}).getAttribute('aria-controls');
      const source = await page.locator('#'+panel).getByTestId('figure-image').getAttribute('src');
      expect(source).toContain('/updated.svg');
    }
    expect(await page.getByRole('tab',{name:/Unsaved changes/}).count()).toBe(0);
    await expect(page.getByTestId('notice')).toContainText('foreign.md');
    for (const name of ['ref.md','second-ref.md']) {
      const disk = await (await page.request.get(origin+'/api/document?path='+encodeURIComponent(file(name)), { headers: { Connection: "close" } })).json();
      expect(disk.source).toContain('./updated.svg');
      expect(disk.source).not.toContain('Other window.');
    }
    expectChildErrors(other, origin + '/api/document');
    const conflict = other.waitForResponse(response => response.url().includes('/api/document') && response.request().method()==='POST');
    await other.getByTestId('save').click(); expect((await conflict).status()).toBe(409);
    await expect(other.getByText('Save conflict',{exact:true}).filter({visible:true})).toBeVisible();
    await expect(activeDocument(other)).toContainText('Other window.');
  } finally { await other.close(); }
  // Saving a newly edited, reloaded tab uses its new revision and cannot revert the image path.
  await row('ref.md').click(); await expect(caption()).toContainText('Applied edit.');
  await caption().click(); await page.keyboard.press('End'); await page.keyboard.type(' After rename.');
  await page.getByTestId('save').click(); await page.locator('[data-testid="status"][data-operation="saved"]').waitFor({state:'attached'});
  const rewritten = await (await page.request.get(origin+'/api/document?path='+encodeURIComponent(file('ref.md')), { headers: { Connection: "close" } })).json();
  expect(rewritten.source).toContain('./updated.svg'); expect(rewritten.source).toContain('After rename.');
  await row('renamed.md').click(); await expect(page.getByTestId('current-file')).toHaveText('renamed.md');
  await context('unused.svg','Rename…');
  // #999: deliver the real listing and recovery read together. The new row can mount in
  // the same commit that closes Rename, before passive effects remove the operation's inert.
  // Keep the actual pointer action and focus assertion; only control the two I/O completions.
  await page.evaluate(async () => {
    const { recoveryStorage } = await import('/src/recovery-storage.ts');
    const fetch = window.fetch, list = recoveryStorage.list;
    let requested = false, releaseFolder, releaseRecords;
    const release = () => { if (releaseFolder && releaseRecords) { releaseFolder(); releaseRecords(); } };
    window.fetch = async (...args) => {
      const folder = !requested && String(args[0]).includes('api/folder?');
      if (folder) requested = true;
      const response = await fetch(...args);
      if (!folder) return response;
      const data = await response.clone().json();
      response.json = async () => data;
      return new Promise(resolve => { releaseFolder = () => { window.fetch = fetch; resolve(response); }; release(); });
    };
    recoveryStorage.list = async (...args) => {
      const records = await list(...args);
      if (!requested) return records;
      return new Promise(resolve => { releaseRecords = () => { recoveryStorage.list = list; resolve(records); }; release(); });
    };
  });
  await fileName.fill('free');
  await fileName.press('Enter');
  // An unreferenced image still shows the folder that was checked before renaming.
  const unreferenced = page.getByRole('dialog',{name:'Update image references?'});
  await expect(unreferenced.getByTestId('image-rename-documents')).toHaveCount(0);
  await unreferenced.getByRole('button',{name:'Rename',exact:true}).click(); await fileName.waitFor({state:'detached'});
  await expect(row('free.svg')).toBeFocused();
  await context('notes.txt','Delete file…'); await cancel(); await expect(row('notes.txt')).toBeFocused();
  await paragraph.click(); await page.keyboard.press('End'); await page.keyboard.type(' Unsaved.');
  await row('b.md').click(); await expect(page.getByTestId('current-file')).toHaveText('b.md');
  await context('renamed.md','Delete file…');
  await dialog.getByRole('button',{name:'Delete and discard changes',exact:true}).click(); await dialog.waitFor({state:'hidden'});
  await expect(row('renamed.md')).toHaveCount(0);
  expect((await recoveryRecords(page)).some(record => record.path === file('renamed.md'))).toBe(false);
  await expect(page.getByTestId('current-file')).toHaveText('b.md');
  expect(await focusedRow()).toBeTruthy();
  await context('notes.txt','Delete file…'); await dialog.getByRole('button',{name:'Delete file',exact:true}).click();
  await dialog.waitFor({state:'hidden'}); await expect(row('notes.txt')).toHaveCount(0);
  // The document locator used by existing Figure NodeViews and future uploads changes in place.
  await row('ref.md').click(); await expect(page.getByTestId('current-file')).toHaveText('ref.md');
  const figureBefore = await activeDocument(page).locator('[data-block="figure"]').elementHandle();
  await context('ref.md','Rename…');
  await fileName.fill('ref-renamed');
  await fileName.press('Enter'); await fileName.waitFor({state:'detached'});
  const image = activeDocument(page).getByTestId('figure-image');
  await expect(image).toHaveAttribute('src', new RegExp(encodeURIComponent(file('ref-renamed.md'))));
  expect(await figureBefore.evaluate(node => node.isConnected)).toBe(true);
  await expect.poll(() => image.evaluate(node => node.complete && node.naturalWidth > 0)).toBe(true);
  const upload = page.waitForRequest(request => request.method() === 'POST' && request.url().includes('/api/asset?'));
  await activeDocument(page).locator('.document-editor').evaluate(el => {
    el.editor.commands.focus('end');
    const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='), ch => ch.charCodeAt(0));
    const data = new DataTransfer(); data.items.add(new File([bytes], 'paste.png', {type:'image/png'}));
    el.dispatchEvent(new ClipboardEvent('paste', {clipboardData:data,bubbles:true,cancelable:true}));
  });
  expect(decodeURIComponent((await upload).url())).toContain(file('ref-renamed.md'));
  await expect(activeDocument(page).getByTestId('figure-image')).toHaveCount(2);
  await context('ref-renamed.md','Delete file…');
  await dialog.getByRole('button',{name:'Delete and discard changes',exact:true}).click(); await dialog.waitFor({state:'hidden'});
  await expect(page.getByTestId('current-file')).toHaveText('b.md');
  expect((await recoveryRecords(page)).some(record => record.path === file('ref-renamed.md'))).toBe(false);
  // Real session tickets in a second window precede its first persisted record. The file
  // action in this window must revoke them even though it cannot suspend that recorder.
  for (const action of ['delete', 'rename']) {
    const name = `race-${action}.md`;
    const other = await page.context().newPage();
    try {
      await other.goto(origin + '/?path=' + encodeURIComponent(file(name)));
      await expect(other.getByTestId('current-file')).toHaveText(name);
      await other.evaluate(async () => {
        const { recoveryStorage } = await import('/src/recovery-storage.ts');
        const write = recoveryStorage.write;
        recoveryStorage.write = async (...args) => {
          window.pendingRecoveryWrite = true;
          await new Promise(resolve => { window.releaseRecoveryWrite = resolve; });
          const result = await write(...args);
          window.pendingRecoveryResult = result;
          return result;
        };
      });
      await activeDocument(other).locator('.document-editor p').first().click();
      await other.keyboard.press('End'); await other.keyboard.type(' Delayed first record.');
      await other.waitForFunction(() => window.pendingRecoveryWrite === true);
      expect((await recoveryRecords(other)).filter(record => record.path === file(name))).toHaveLength(0);
      await context(name, action === 'delete' ? 'Delete file…' : 'Rename…');
      if (action === 'rename') {
        await fileName.fill('race-renamed');
        await fileName.press('Enter');
        await expect(row('race-renamed.md')).toBeFocused();
      } else {
        await dialog.getByRole('button',{name:'Delete file',exact:true}).click();
        await dialog.waitFor({state:'hidden'});
      }
      await expect(row(name)).toHaveCount(0);
      await other.evaluate(() => window.releaseRecoveryWrite());
      await other.waitForFunction(() => typeof window.pendingRecoveryResult === 'boolean');
      expect(await other.evaluate(() => window.pendingRecoveryResult)).toBe(false);
      expect((await recoveryRecords(other)).filter(record => record.path === file(name))).toHaveLength(0);
    } finally { await other.close(); }
  }
  // Rename/delete invalidate a pending open before its delayed read can admit a tab.
  for (const action of ['rename','delete']) {
    const name=`pending-${action}.md`, target=file(name);
    let release,arrived,finished;
    const gate=new Promise(resolve=>{release=resolve;});
    const started=new Promise(resolve=>{arrived=resolve;});
    const done=new Promise(resolve=>{finished=resolve;});
    const delayed=async route=>{
      if(decodeURIComponent(route.request().url().split('?path=')[1]??'')!==target)return route.fallback();
      const response=await route.fetch({headers:{...route.request().headers(),Connection:'close'}});
      arrived();await gate;await route.fulfill({response});finished();
    };
    await page.route('**/api/document?**',delayed);
    try {
      await row(name).click();await started;
      await context(name,action==='rename'?'Rename…':'Delete file…');
      if (action === 'rename') {
        await fileName.fill('pending-renamed');
        await fileName.press('Enter');
        await expect(row('pending-renamed.md')).toBeFocused();
      } else {
        await dialog.getByRole('button',{name:'Delete file',exact:true}).click();
        await dialog.waitFor({state:'hidden'});
      }
      release(); await done;
      await expect(row(name)).toHaveCount(0);
      await expect(page.getByRole('tab',{name,exact:true})).toHaveCount(0);
      expect((await recoveryRecords(page)).filter(record=>record.path===target)).toHaveLength(0);
    } finally {release();await page.unroute('**/api/document?**',delayed);}
  }
  await row('pending-renamed.md').click();
  await expect(page.getByRole('tab',{name:'pending-renamed.md',exact:true})).toHaveCount(1);
  const recoveryBeforeFailure=await recoveryRecords(page);
  let deletionAttempts=0;
  await page.route('**/api/file',route=>{deletionAttempts++;return route.fulfill({status:500,json:{error:'Fixture deletion failure'}});});
  try {
    await context('pending-renamed.md','Delete file…');
    await dialog.getByRole('button',{name:'Delete file',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    await deleteFailed('pending-renamed.md','Fixture deletion failure');
    expect(deletionAttempts).toBe(1);
    expect(await recoveryRecords(page)).toEqual(recoveryBeforeFailure);
    await expect(page.getByRole('tab',{name:'pending-renamed.md',exact:true})).toHaveCount(1);
    await expect(row('pending-renamed.md')).toHaveCount(1);
  } finally {await page.unroute('**/api/file');}
  // Other work goes on while the Host deletes files, and a failure gives the open document back as it was.
  {
    const files = await holdDeletions('**/api/file');
    const target = 'pending-renamed.md', panelOf = async name => page.locator('#'+await page.getByRole('tab',{name}).getAttribute('aria-controls'));
    try {
      const text = activeDocument(page).locator('.document-editor p').first();
      await text.click(); await page.keyboard.press('End'); await page.keyboard.type(' Unsaved before deletion.');
      await expect.poll(async () => (await recoveryRecords(page)).some(record => record.path === file(target))).toBe(true);
      const kept = await panelOf(target+', Unsaved changes');
      await context(target,'Delete file…');
      await dialog.getByRole('button',{name:'Delete and discard changes',exact:true}).click();
      await deleting(target);
      // The document being deleted takes neither input nor Save.
      await expect(kept.locator('.document-column')).toHaveAttribute('inert');
      await expect(page.getByTestId('save')).toBeDisabled();
      await expect(page.locator('[data-testid="status"][data-operation="deleting"]')).toHaveCount(1);
      await page.keyboard.press('Control+s');
      await page.keyboard.press('Control+z');
      // Another document opens, takes edits, records them for recovery and saves.
      await row('b.md').click(); await expect(page.getByTestId('current-file')).toHaveText('b.md');
      await activeDocument(page).locator('.document-editor p').first().click();
      await page.keyboard.press('End'); await page.keyboard.type(' Written while deleting.');
      await expect.poll(async () => (await recoveryRecords(page)).some(record => record.path === file('b.md'))).toBe(true);
      const saved = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/api/document'));
      await page.keyboard.press('Control+s');
      expect((await saved).ok()).toBe(true);
      await expect(page.getByRole('tab',{name:'b.md',exact:true})).toBeVisible();
      // A second file goes at the same time, and finishing it leaves the focus in the document.
      await context('second-ref.md','Delete file…');
      await dialog.getByRole('button',{name:/^Delete/}).click();
      await deleting('second-ref.md');
      await deleting(target);
      expect(files.held.map(item => item.path)).toEqual([file(target),file('second-ref.md')]);
      await activeDocument(page).locator('.document-editor p').first().click();
      await files.held[1].reply();
      await expect(row('second-ref.md')).toHaveCount(0);
      expect(await page.evaluate(() => Boolean(document.activeElement?.closest('.document-editor')))).toBe(true);
      await expect(page.getByTestId('external-change')).toHaveCount(0);
      await expect(page.getByTestId('delete-error')).toHaveCount(0);
      await files.held[0].reply({status:400,json:{error:'Fixture deletion failure'}});
      await deleteFailed(target,'Fixture deletion failure');
      await page.getByRole('tab',{name:target+', Unsaved changes',exact:true}).click();
      await expect(kept).toContainText('Keep the other tab. Unsaved before deletion.');
      await expect.poll(async () => (await recoveryRecords(page)).some(record => record.path === file(target))).toBe(true);
      // Undo history survived, and the document takes input again.
      await kept.locator('.document-editor p').first().click();
      await page.keyboard.press('Control+z');
      await expect(kept).not.toContainText('Unsaved before deletion.');
      await expect(page.getByRole('tab',{name:target,exact:true})).toBeVisible();
    } finally { await files.stop(); }
  }
  // Rename starts on tab A; an earlier open of B lands and selects B before A's reply.
  // The reply renames A only; B stays selected with its own content, and A shows no outside change.
  {
    const later=file('race-renamed.md');
    let releaseOpen,openArrived,openDone,releaseRename,renameArrived;
    const openGate=new Promise(resolve=>{releaseOpen=resolve;}), openStarted=new Promise(resolve=>{openArrived=resolve;}), opened=new Promise(resolve=>{openDone=resolve;});
    const renameGate=new Promise(resolve=>{releaseRename=resolve;}), renameStarted=new Promise(resolve=>{renameArrived=resolve;});
    const delayedOpen=async route=>{
      if(decodeURIComponent(route.request().url().split('?path=')[1]??'')!==later)return route.fallback();
      const response=await route.fetch({headers:{...route.request().headers(),Connection:'close'}});
      openArrived();await openGate;await route.fulfill({response});openDone();
    };
    const delayedRename=async route=>{
      if(route.request().method()!=='PATCH')return route.fallback();
      const response=await route.fetch({headers:{...route.request().headers(),Connection:'close'}});
      renameArrived();await renameGate;await route.fulfill({response});
    };
    await page.route('**/api/document?**',delayedOpen);
    await page.route('**/api/file',delayedRename);
    try {
      await expect(page.getByTestId('current-file')).toHaveText('pending-renamed.md');
      await row('race-renamed.md').click();await openStarted;
      await context('pending-renamed.md','Rename…');
      await fileName.fill('late-renamed');
      await fileName.press('Enter');await renameStarted;
      releaseOpen();await opened;
      // The operation guard makes the tab strip inert while Rename is pending.
      await expect(page.locator('[role="tab"][aria-selected="true"]',{hasText:'race-renamed.md'})).toHaveCount(1);
      // The periodic revision check sees A's old path gone before the reply reaches the Editor.
      // That is this window's own Rename, not an outside change.
      await page.waitForResponse(async response=>response.url().includes('/api/folder-version?')&&
        (await response.json()).revisions?.some(item=>item.path===file('pending-renamed.md')&&item.revision===null));
      releaseRename(); await expect(fileName).toHaveCount(0);
      expect(await page.getByTestId('external-change').count()).toBe(0);
      await expect(row('late-renamed.md')).toHaveCount(1);
      await expect(page.getByRole('tab',{name:'pending-renamed.md',exact:true})).toHaveCount(0);
      const renamedTab=page.getByRole('tab',{name:'late-renamed.md',exact:true});
      await expect(renamedTab).toHaveAttribute('aria-selected','false');
      await expect(page.locator('#'+await renamedTab.getAttribute('aria-controls'))).toContainText('Keep the other tab.');
      await expect(page.getByRole('tab',{name:'race-renamed.md',exact:true})).toHaveAttribute('aria-selected','true');
      await expect(page.getByTestId('current-file')).toHaveText('race-renamed.md');
      await expect(activeDocument(page)).toContainText('Rename race');
    } finally {releaseOpen();releaseRename();await page.unroute('**/api/document?**',delayedOpen);await page.unroute('**/api/file',delayedRename);}
  }
  // A document outside the opened folders is checked only on window focus. Its outside Save during
  // a Rename in an opened folder is still detected by the focus check that lands before the reply.
  {
    await closeFolder(root);
    await openFolderPicker(page);
    await page.getByTestId('folder-path').fill(root+sep+'nested');
    await page.getByTestId('folder-open').click(); await row('ref.md').waitFor();
    const outsidePanel=page.locator('#'+await page.getByRole('tab',{name:'b.md',exact:true}).getAttribute('aria-controls'));
    await expect(outsidePanel).toContainText('Beta.'); await expect(outsidePanel).not.toContainText('Outside save.');
    let releaseRename,renameArrived;
    const renameGate=new Promise(resolve=>{releaseRename=resolve;}), renameStarted=new Promise(resolve=>{renameArrived=resolve;});
    const delayedRename=async route=>{
      if(route.request().method()!=='PATCH')return route.fallback();
      const response=await route.fetch({headers:{...route.request().headers(),Connection:'close'}});
      renameArrived();await renameGate;await route.fulfill({response});
    };
    await page.route('**/api/file',delayedRename);
    const other=await page.context().newPage();
    try {
      await context('ref.md','Rename…');
      await fileName.fill('ref-late');
      await fileName.press('Enter');await renameStarted;
      await other.goto(origin+'/?path='+encodeURIComponent(file('b.md')));
      await expect(other.getByTestId('current-file')).toHaveText('b.md');
      await activeDocument(other).locator('.document-editor p').first().click();
      await other.keyboard.press('End'); await other.keyboard.type(' Outside save.');
      await other.getByTestId('save').click(); await other.locator('[data-testid="status"][data-operation="saved"]').waitFor({state:'attached'});
      // Advance past the two-second cooldown before returning focus once.
      await page.clock.install();
      await page.clock.fastForward(2100);
      await Promise.all([
        page.waitForResponse(async response=>response.url().includes('/api/folder-version?')&&!response.url().includes('root=')&&
          (await response.json()).revisions?.some(item=>item.path===file('b.md')), {timeout:10000}),
        page.evaluate(()=>window.dispatchEvent(new Event('focus'))),
      ]);
      releaseRename(); await expect(fileName).toHaveCount(0); await row('ref-late.md').waitFor();
      await expect(outsidePanel).toContainText('Outside save.');
    } finally {releaseRename();await other.close();await page.unroute('**/api/file',delayedRename);}
  }
  // Windows opens the same folder under another letter case, and the tab keeps that spelling.
  if (sep === '\\') {
    await closeFolder(root+sep+'nested');
    await openDocument(page, root.toLowerCase()+sep+'notes-copy.txt');
    await expect(page.getByTestId('current-file')).toHaveText('notes-copy.txt');
    await closeFolder(root.toLowerCase());
    await openFolderPicker(page);
    await page.getByTestId('folder-path').fill(root);
    await page.getByTestId('folder-open').click();
    await context('notes-copy.txt','Delete file…');
    const remove = dialog.getByRole('button',{name:'Delete file',exact:true});
    await remove.click();
    await expect(remove).toHaveAccessibleDescription('Close the tabs opened with a different path spelling, then delete again: notes-copy.txt');
    await cancel();
    await expect(row('notes-copy.txt')).not.toHaveAttribute('aria-busy');
    await page.getByRole('button',{name:'Close notes-copy.txt',exact:true}).click();
    await context('notes-copy.txt','Delete file…');
    await remove.click();
    await expect(row('notes-copy.txt')).toHaveCount(0);
  }
  return {metadata,root,renamedWithoutRead:true,undoPreserved:true,recoveryMovedAndDeleted:true,otherWindowFirstWriteRevoked:true,
    dirtyReferenceRefused:true,draftReferenceRefused:true,cleanReferenceTabsReloaded:true,otherWindowSaveConflict:true};
}
