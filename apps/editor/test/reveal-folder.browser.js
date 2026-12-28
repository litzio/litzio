// Folder menus are common; only the Desktop capability enables the OS Explorer action.
async (page, { openFolderPicker, screenshots = false, expect }) => {
  const ready = () => page.locator('[data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
  const source = await (await page.request.get(page.url().split('/').slice(0, 3).join('/') + '/api/document', { headers: { Connection: "close" } })).json();
  const sep = source.path.includes('\\') ? '\\' : '/';
  const root = source.path.split(sep).slice(0, -4).concat('tmp', 'folder-navigation').join(sep);
  const open = async () => {
    await openFolderPicker(page);
    await page.getByTestId('folder-path').fill(root + sep);
    await page.getByTestId('folder-open').click();
    await page.getByTestId('folder').waitFor();
  };
  await open();
  const folder = page.getByTestId('folder');
  const closeMenu = async () => {
    await page.getByRole('menu').and(page.locator(':focus-within')).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('menu').waitFor({state:'hidden'});
  };
  await folder.getByRole('button', {name:'More actions', exact:true}).click();
  await expect(page.getByRole('menuitem', {name:'Open in File Explorer', exact:true})).toHaveCount(0);
  await closeMenu();
  await folder.getByRole('button', {name:'More actions for guides', exact:true}).click();
  await expect(page.getByRole('menuitem', {name:'Open in File Explorer', exact:true})).toHaveCount(0);
  await expect(page.getByRole('menuitem', {name:'Delete folder…', exact:true})).toHaveAttribute('aria-disabled','true');
  await closeMenu();
  const index = folder.getByRole('treeitem', {name:'index.md', exact:true});
  await index.click({button:'right'});
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(page.getByRole('menuitem', {name:'Open in File Explorer', exact:true})).toHaveCount(0);
  await closeMenu();
  await page.addInitScript(() => {
    window.__explorer = { calls: [], files: [], fail: false };
    // Main's queue outlives the page: a taken request is gone, a waiting one survives a reload.
    const requests = change => {
      const queue = JSON.parse(sessionStorage.getItem('open-folders') ?? '[]');
      const result = change(queue);
      sessionStorage.setItem('open-folders', JSON.stringify(queue));
      return result;
    };
    window.__requestFolders = (...folders) => { requests(queue => queue.push(...folders)); window.__folderRequested?.(); };
    window.litzioDesktop = {
      reportPendingWork: () => {},
        hostConnection: async () => ({url:location.origin, instanceId:"fixture", productVersion:"test", desktopVersion:"test"}),
        checkDaemon: async () => {},
      setTheme: async () => false, setWindowBackground: async () => {},
      info: async () => ({version:'0.0.2', channel:'beta', updatesSupported:false, update:{phase:'idle'}, postponed:null}),
      onUpdateState: () => () => {}, onRestartCheck: () => () => {},
      nextExplorerRequest: async ready => requests(queue => ready || typeof queue[0] === "string" ? queue.shift() : undefined),
      onExplorerRequest: listener => { window.__folderRequested = listener; return () => { delete window.__folderRequested; }; },
      showFileInExplorer: async path => {
        window.__explorer.files.push(path);
        if (window.__explorer.fail) throw Error('File deleted');
      },
      openFolderInExplorer: async path => {
        window.__explorer.calls.push(path);
        if (window.__explorer.fail) throw Error('Folder deleted');
      },
    };
  });
  await page.reload(); await ready(); await folder.waitFor();
  await folder.getByRole('button', {name:'More actions', exact:true}).click();
  const action = page.getByRole('menuitem', {name:'Open in File Explorer', exact:true});
  await expect(action).toBeVisible();
  if (screenshots) {
    await page.setViewportSize({width:1440, height:900});
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({path:'tmp/reveal-folder-1440.png'});
  }
  await action.click();
  await expect.poll(() => page.evaluate(() => window.__explorer.calls)).toEqual([root]);
  const child = folder.getByRole('treeitem', {name:'guides', exact:true});
  const expanded = await child.getAttribute('aria-expanded');
  await folder.getByRole('button', {name:'More actions for guides', exact:true}).click();
  await action.click();
  await expect.poll(() => page.evaluate(() => window.__explorer.calls)).toEqual([root, root + sep + 'guides']);
  await expect(child).toHaveAttribute('aria-expanded', expanded);
  await index.click({button:'right'});
  await action.click();
  await expect.poll(() => page.evaluate(() => window.__explorer.files)).toEqual([root + sep + 'index.md']);
  await index.click();
  await page.getByText('Start here.', {exact:true}).first().waitFor();
  await ready();
  await page.evaluate(() => { window.__explorer.fail = true; });
  await folder.getByRole('button', {name:'More actions', exact:true}).click(); await action.click();
  await expect(page.getByText('Could not open the folder in File Explorer. Check that it still exists and is accessible.', {exact:true})).toBeVisible();
  await folder.getByRole('button', {name:'More actions', exact:true}).click();
  await page.getByRole('menuitem', {name:'Close folder', exact:true}).click();
  await expect(folder).toHaveCount(0);
  await page.setViewportSize({width:1440, height:900});
  await page.evaluate(() => { window.__explorer.fail = false; });
  const fileMenu = page.getByRole('button', {name:'File actions', exact:true});
  if (screenshots) {
    for (const theme of ['light', 'dark']) {
      await page.evaluate(async theme => {
        const { i18n } = await import('/src/i18n.ts');
        const { applyTheme } = await import('/src/theme.ts');
        await i18n.changeLanguage('ko');
        await applyTheme(theme, false);
        await document.fonts.ready;
      }, theme);
      await page.getByRole('button', {name:'파일 작업', exact:true}).click();
      await expect(page.getByRole('menu')).toBeVisible();
      await page.screenshot({path:'tmp/reveal-tab-'+theme+'.png', animations:'disabled',
        clip:{x:0, y:0, width:1440, height:400}});
      await closeMenu();
    }
    await page.evaluate(async () => { await (await import('/src/i18n.ts')).i18n.changeLanguage('en'); });
  }
  await fileMenu.click();
  await expect(action).toBeVisible();
  await action.click();
  await expect.poll(() => page.evaluate(() => window.__explorer.files)).toEqual([root + sep + 'index.md', root + sep + 'index.md']);
  await openFolderPicker(page);
  const sortRootPath = root.split(sep).slice(0, -1).concat('explorer-sort').join(sep);
  await page.getByTestId('folder-path').fill(sortRootPath + sep);
  const openSortFolder = page.getByTestId('folder-open');
  await expect(openSortFolder).toBeEnabled();
  await openSortFolder.click();
  const sortRoot = page.getByRole('region', {name:'explorer-sort', exact:true});
  const assets = sortRoot.getByRole('treeitem', {name:'Assets', exact:true});
  await assets.click();
  await expect(sortRoot.getByRole('treeitem', {name:'note.md', exact:true})).toBeVisible();
  const sortMenu = sortRoot.getByRole('button', {name:'More actions', exact:true});
  const typeSort = page.getByRole('menuitemradio', {name:'Type', exact:true});
  const rootNames = sortRoot.locator('[role="treeitem"][aria-level="1"] .sidebar-tree-name');
  const byType = ['Assets', 'Plan.doc', 'Design.docx', 'Audio.m4a', 'Voice.m4a', 'Notes.md', 'Budget.pdf', 'Report.PDF', 'Checklist'];
  await sortMenu.click();
  await expect(page.getByRole('menuitemradio', {name:'Name', exact:true})).toHaveAttribute('aria-checked', 'true');
  await typeSort.click();
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(rootNames).toHaveText(byType);
  await expect(assets).toHaveAttribute('aria-expanded', 'true');
  await expect(assets).toHaveAttribute('tabindex', '0');
  const plan = sortRoot.getByRole('treeitem', {name:'Plan.doc', exact:true});
  await plan.focus();
  await plan.press('ArrowDown');
  await expect(sortRoot.getByRole('treeitem', {name:'Design.docx', exact:true})).toBeFocused();
  await page.reload();
  await expect(rootNames).toHaveText(byType);
  await sortMenu.click();
  await expect(typeSort).toHaveAttribute('aria-checked', 'true');
  await closeMenu();
  if (screenshots) {
    for (const theme of ['light', 'dark']) {
      await page.evaluate(async theme => {
        const { i18n } = await import('/src/i18n.ts');
        const { applyTheme } = await import('/src/theme.ts');
        await i18n.changeLanguage('ko');
        await applyTheme(theme, false);
        await document.fonts.ready;
      }, theme);
      await sortRoot.getByRole('treeitem', {name:'Notes.md', exact:true}).click({button:'right'});
      await expect(page.getByRole('menu')).toBeVisible();
      await page.screenshot({path:`tmp/file-${theme}.png`, animations:'disabled'});
      await closeMenu();
      await sortRoot.getByRole('button', {name:'더 많은 작업', exact:true}).click();
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      await menu.evaluate(async element => { await Promise.all(element.getAnimations().map(animation => animation.finished)); });
      await page.screenshot({path:`tmp/explorer-sort-captures/after-menu-${theme}.png`});
      await closeMenu();
      await page.screenshot({path:`tmp/explorer-sort-captures/after-list-${theme}.png`});
    }
    await page.evaluate(async () => (await import('/src/i18n.ts')).i18n.changeLanguage('en'));
  }
  await page.evaluate(() => { window.__explorer.fail = true; });
  await sortRoot.getByRole('treeitem', {name:'Budget.pdf', exact:true}).click({button:'right'});
  await action.click();
  await expect(page.getByText('Could not show the file in File Explorer. Check that it still exists and is accessible.', {exact:true})).toBeVisible();

  // Folders sent from the OS file manager. Requests waiting before the page is ready open once, in order.
  const sectionToggle = region => region.locator('.sidebar-folder-toggle');
  const waiting = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('open-folders')));
  await sortMenu.click();
  await page.getByRole('menuitem', {name:'Close folder', exact:true}).click();
  await expect(sortRoot).toHaveCount(0);
  await page.evaluate(folders => sessionStorage.setItem('open-folders', JSON.stringify(folders)),
    [sortRootPath, root]);
  // Requests wait for a verified connection; this stand-in Host has no daemon of its own.
  const health = await page.evaluate(async () => ({protocolVersion:(await import('/shared/daemon-version.ts')).DAEMON_PROTOCOL, instanceId:'fixture', productVersion:'0.0.2'}));
  await page.route('**/daemon/health', route => route.fulfill({json:health}));
  await page.reload();
  const navigation = page.getByRole('region', {name:'folder-navigation', exact:true});
  await expect(sectionToggle(navigation)).toBeFocused();
  await expect(page.locator('[data-testid="folder"]')).toHaveCount(2);
  expect(await waiting()).toEqual([]);
  // The Explorer view returns from tab full screen and a collapsed Sidebar; an open folder is not added again.
  await navigation.getByRole('treeitem', {name:'index.md', exact:true}).click();
  await ready();
  await page.getByRole('button', {name:'Collapse Explorer'}).click();
  await page.keyboard.press('F11');
  await expect(page.locator('.app-shell--fullscreen')).toHaveCount(1);
  await page.evaluate(folder => window.__requestFolders(folder), sortRootPath);
  await expect(sectionToggle(sortRoot)).toBeFocused();
  await expect(page.locator('.app-shell--fullscreen')).toHaveCount(0);
  await page.evaluate(folder => window.__requestFolders(folder), root + sep + 'guides');
  await expect(navigation.getByRole('treeitem', {name:'guides', exact:true})).toBeFocused();
  await expect(page.getByTestId('notice')).toHaveText('Already inside the opened folder folder-navigation.');
  await expect(page.locator('[data-testid="folder"]')).toHaveCount(2);
  // Only the open file is tinted (#2802). Each tree still remembers its own last position.
  const materials = navigation.getByRole('treeitem', {name:'자료', exact:true});
  const openFile = sortRoot.getByRole('treeitem', {name:'Notes.md', exact:true});
  const tinted = () => page.locator('[data-testid="folder"] [role="treeitem"]').evaluateAll(rows => rows
    .filter(row => getComputedStyle(row).backgroundColor !== 'rgba(0, 0, 0, 0)').map(row => row.querySelector('.sidebar-tree-name').textContent));
  await materials.click();
  await assets.click();
  await openFile.click();
  await expect(openFile).toHaveAttribute('aria-current', 'page');
  await ready();
  await page.mouse.move(700, 850);
  await expect.poll(tinted).toEqual(['Notes.md']);
  await navigation.getByRole('button', {name:'More actions', exact:true}).focus();
  await page.keyboard.press('Tab');
  await expect(materials).toBeFocused();
  await expect(materials).not.toHaveCSS('box-shadow', 'none');
  await expect.poll(tinted).toEqual(['Notes.md']);
  // Its context menu marks the folder only while open.
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menu')).toBeVisible();
  await expect.poll(tinted).toEqual(['Notes.md', '자료']);
  await closeMenu();
  await expect(materials).toBeFocused();
  await expect.poll(tinted).toEqual(['Notes.md']);
  // An open dialog keeps its place and focus while the folder opens behind it.
  await sortMenu.click();
  await page.getByRole('menuitem', {name:'Close folder', exact:true}).click();
  await page.getByRole('button', {name:'Settings', exact:true}).click();
  const settings = page.getByTestId('settings-dialog');
  await expect(settings.locator('nav button[aria-current=page]')).toBeFocused();
  await page.evaluate(folder => window.__requestFolders(folder), sortRootPath);
  await expect(page.locator('[data-testid="folder"]')).toHaveCount(2);
  await expect(settings.locator('nav button[aria-current=page]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();

  // File requests wait for the catalog, even before the plugin declares a loading screen.
  const plugin = 'fixture.explorer';
  const file = { plugin, actionId:'open', path:source.path };
  const other = { ...file, path:root + sep + 'index.md' };
  let loading = true;
  const screen = {plugin, id:'main', title:'Fixture', primary:true, entry:'screen.jsx', icon:'FileText', codeRevision:'1',
    fileActions:[{ id:'open', label:'Open', icon:'FileText', extensions:['.md'], screenId:'main', openByDefault:true }],
    code:`export default React => function Screen({fileOpen}) {
      return React.createElement('div', {'data-testid':'received-file'}, fileOpen.actionId + ' ' + fileOpen.path);
    }`};
  await page.route('**/api/plugin-screens', route => route.fulfill({json:{
    screens:loading ? [] : [screen], fileActionsState:loading ? 'loading' : 'ready', receipt:{outcome:'success'}
  }}));
  await page.evaluate(items => sessionStorage.setItem('open-folders', JSON.stringify(items)), [file, other]);
  await page.reload();
  await expect(navigation).toBeVisible();
  await page.waitForFunction(() => !!window.__folderRequested);
  expect(await waiting()).toEqual([file, other]);
  loading = false;
  await page.evaluate(() => window.dispatchEvent(new Event('plugins-changed')));
  const received = page.getByTestId('received-file');
  await expect(received).toHaveCount(2);
  await expect(received.filter({visible:true})).toHaveText('open ' + other.path);
  await expect(received).toHaveText(['open ' + file.path, 'open ' + other.path]);
  await page.getByRole('button', {name:'Settings', exact:true}).click();
  const currentSetting = settings.locator('nav button[aria-current=page]');
  await expect(currentSetting).toBeFocused();
  const behindSettings = { ...file, path:sortRootPath + sep + 'Notes.md' };
  await page.evaluate(item => window.__requestFolders(item), behindSettings);
  await expect(received.filter({visible:true})).toHaveText('open ' + behindSettings.path);
  await expect(currentSetting).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await page.evaluate(item => window.__requestFolders(item), {...file, actionId:'disabled'});
  await expect(page.getByText('The plugin file action is unavailable: ' + file.path, {exact:true})).toBeVisible();
  expect(await waiting()).toEqual([]);
}
