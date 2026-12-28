// Production bundle, real HTTP and two independent allowed roots. No mocked file API.
async (page, { expectChildErrors, openFolderPicker, openPath, waitForActivePath, reloadDocument, bibliographyFixture, httpHostFixture, screenshots, expect, brand, clickAndWaitForPageClose }) => {
  page.setDefaultTimeout(15000);
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const ready = () => page.locator('[data-testid="document-start"], [data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
  const origin = page.url().split('/').slice(0, 3).join('/');
  const secureContext = await page.evaluate(() => isSecureContext);
  const start = await (await page.request.get(origin + '/api/document', { headers: { Connection: "close" } })).json();
  check(start.start && start.allowedRoots?.length === 2 && !start.sample, 'Production HTTP must start without a sample and with two roots');
  const [a, b] = start.allowedRoots;
  const sep = a.includes('\\') ? '\\' : '/';
  const join = (...parts) => parts.join(sep);
  const fileA = join(a, 'fixture', 'a.md'), fileB = join(b, 'fixture', 'b.md');
  const stale = a + '-outside';
  await page.evaluate(({stale, valid, paths}) => {
    localStorage.setItem("litzio.recentFolders.v2", JSON.stringify([stale, valid]));
    localStorage.setItem("litzio.recentDocuments.v1", JSON.stringify(paths.map(path => ({path, openedAt: Date.now(), savedAt: path.startsWith(stale) ? Date.now() : null}))));
  }, {stale, valid:join(a, 'fixture'), paths:[join(stale, 'outside.md'), fileB, join(a, 'missing.md'), fileA]});
  const reads = [];
  const trackRead = request => { if (request.url().includes('/api/document?path=')) reads.push(request.url()); };
  page.on('request', trackRead);
  await page.reload(); await ready();
  check(await page.getByText(stale, {exact:true}).filter({visible:true}).count() === 0, 'Stale outside Recent must be hidden');
  const home = page.getByTestId('document-start');
  await expect(home.getByText('outside.md', {exact:true})).toHaveCount(0);
  const recent = home.getByRole('region', {name:'Recent documents'});
  await expect(recent.getByRole('listitem')).toHaveCount(3);
  await expect(home.getByText('Recent folders')).toHaveCount(0);
  page.off('request', trackRead);
  check(!reads.length, 'Recent documents must not fetch files at startup');
  const missing = recent.getByRole('button', {name:/missing\.md/});
  await missing.click();
  await expect(page.getByTestId('error')).toBeVisible();
  await expect(missing).toBeVisible();
  await page.getByRole('button', {name:'Dismiss error', exact:true}).click();
  await missing.focus();
  await page.keyboard.press('Tab');
  const remove = recent.getByRole('button', {name:'Remove from list'});
  await expect(remove.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(missing).toHaveCount(0);
  const openA = recent.getByRole('button', {name:/a\.md/});
  await expect(openA).toBeFocused();
  await page.keyboard.press('Enter');
  await waitForActivePath(page, fileA);
  await page.getByRole('button', {name:'Close a.md', exact:true}).click();
  // Reopening moves A to the front. Removing the last entry falls back to A.
  await expect(recent.getByRole('listitem').last()).toContainText('b.md');
  await remove.last().press('Enter');
  await expect(remove).toHaveCount(1);
  await expect(openA).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(remove).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(home.getByRole('region', {name:'Recent folders'}).getByRole('button').first()).toBeFocused();
  await expect(home.getByText('Recent folders')).toBeVisible();
  await expect(recent).toHaveCount(0);
  // Opening a.md again from the tree below also verifies removal left the file intact.
  const sidebar = page.getByTestId('sidebar');
  const picker = page.getByRole('dialog', {name:'Open folder', exact:true});
  const openPicker = async () => {
    await openFolderPicker(page);
    await picker.waitFor();
  };
  const browseRequests = [];
  const trackBrowse = request => { if (request.url().includes('/api/folder-browse?')) browseRequests.push(decodeURIComponent(request.url().split('path=')[1].split('&')[0].replace(/\+/g, ' '))); };
  page.on('request', trackBrowse);
  await openPicker();
  await page.getByTestId('folder-path').fill('');
  await page.getByTestId('folder-path').pressSequentially(a, {delay: 20});
  await picker.getByRole('option', {name:'fixture', exact:true}).waitFor();
  check(browseRequests.every(value => start.allowedRoots.some(root => value === root || value.startsWith(root + sep))), 'Opening and typing an allowed root never lists its parent');
  page.off('request', trackBrowse);
  const places = picker.getByRole('region', {name:'Start from', exact:true});
  await places.getByTitle(a, {exact:true}).click();
  await picker.getByRole('option', {name:'fixture', exact:true}).waitFor();
  check(await picker.getByRole('button', {name:'Up', exact:true}).isDisabled(), 'Up cannot leave an allowed root');
  check(await picker.getByRole('navigation', {name:'Folder location'}).getByRole('button').count() === 1, 'Root location retains its breadcrumb');
  check(await places.getByRole('button').count() === start.allowedRoots.length, 'Only allowed roots are starting places');
  for (const path of start.allowedRoots) {
    const button = places.getByTitle(path, {exact:true});
    check(await button.innerText() === path.split(sep).pop() && await button.getAttribute('aria-description') === path,
      'Every shared root retains its actual name and accessible full path');
  }
  const currentRoot = places.getByTitle(a, {exact:true});
  const otherRoot = places.getByTitle(b, {exact:true});
  const rootStyle = button => button.evaluate(element => {
    const style = getComputedStyle(element);
    return {background:style.backgroundColor, color:style.color, weight:style.fontWeight, shadow:style.boxShadow};
  });
  await page.mouse.move(0, 0);
  const activeStyle = await rootStyle(currentRoot), inactiveStyle = await rootStyle(otherRoot);
  check(await currentRoot.getAttribute('aria-current') === 'location' && !await otherRoot.getAttribute('aria-current') &&
    activeStyle.background !== inactiveStyle.background && activeStyle.color !== inactiveStyle.color && activeStyle.weight === inactiveStyle.weight && activeStyle.shadow === inactiveStyle.shadow,
    'Current root uses selected background and text, with semantic location announced');
  await expect(currentRoot.locator('svg')).toHaveCSS('color', activeStyle.color);
  await currentRoot.focus();
  // Traverse a sibling and return through keyboard focus, independently of location.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  check(await currentRoot.evaluate(element => element === document.activeElement && element.matches(':focus-visible')) &&
    (await rootStyle(currentRoot)).shadow !== activeStyle.shadow, 'Keyboard focus remains visible on the current root');
  await otherRoot.click();
  await picker.getByRole('option', {name:'fixture', exact:true}).waitFor();
  check(await otherRoot.getAttribute('aria-current') === 'location' && !await currentRoot.getAttribute('aria-current') &&
    await sidebar.getByTestId('folder').count() === 0, 'Switching roots navigates without opening a folder');
  await currentRoot.click();
  await picker.getByRole('option', {name:'fixture', exact:true}).waitFor();
  await page.setViewportSize({width:1440, height:900});
  if (screenshots) await page.screenshot({path:'tmp/http-host-capture/roots-wide.png'});
  await page.setViewportSize({width:640, height:812});
  const box = await picker.boundingBox();
  check(box.x >= 0 && box.x + box.width <= 640 && box.y >= 0 && box.y + box.height <= 812, 'Restricted picker fits a narrow viewport');
  if (screenshots) await page.screenshot({path:'tmp/http-host-capture/roots-narrow.png'});
  await page.setViewportSize({width:1280, height:720});
  // A typed outside path does not trigger a listing.
  browseRequests.length = 0;
  page.on('request', trackBrowse);
  await picker.getByRole('button', {name:'Edit path',exact:true}).click();
  await page.getByTestId('folder-path').fill(stale + sep);
  await page.getByTestId('folder-picker-meta').getByText('Path is outside the allowed folders.', {exact:true}).waitFor();
  check(await page.getByTestId('folder-open').isDisabled(), 'A typed outside path is not a confirmation target');
  await page.getByTestId('folder-path').blur();
  check(browseRequests.length === 0, 'Outside paths are not listed');
  page.off('request', trackBrowse);
  await places.getByTitle(a, {exact:true}).click();
  await picker.getByRole('option', {name:'fixture', exact:true}).click();
  await page.getByTestId('folder-open').click(); await picker.waitFor({state:'detached'});
  // Folder preview works before a document exists, using the production Host's selected root.
  await sidebar.getByRole('treeitem', {name:'diagram.svg', exact:true}).click();
  const preview = page.locator('[data-slot="dialog-content"]');
  await preview.getByRole('img', {name:'diagram.svg',exact:true}).waitFor();
  const folderImage = await page.request.get(`${origin}/api/file-preview?root=${encodeURIComponent(a)}&path=${encodeURIComponent(a + sep + 'fixture' + sep + 'diagram.svg')}`, { headers: { Connection: "close" } });
  check(folderImage.status() === 200 && folderImage.headers()['content-type'] === 'image/svg+xml' && folderImage.headers()['content-security-policy'].startsWith('sandbox;'), 'Production preview uses shared safe image handler');
  await page.keyboard.press('Escape'); await preview.waitFor({state:'detached'});
  await sidebar.getByRole('treeitem', {name:'a.md', exact:true}).click({button:'right'});
  await page.getByRole('menuitem', {name:'Delete file…',exact:true}).click();
  await page.getByRole('dialog', {name:'Move file to Trash?',exact:true}).waitFor();
  check(await page.getByRole('button', {name:'Move to Trash',exact:true}).isVisible(), 'HTTP deletion confirmation contradicts the trash capability');
  await page.getByRole('button', {name:'Cancel',exact:true}).click();
  // Start a second window while tab memory is empty. It must follow the other window's save.
  const observer = await page.context().newPage();
  await observer.goto(origin);
  const observerHome = observer.getByTestId('document-start');
  await expect(observerHome.getByText('Recent folders')).toBeVisible();
  await page.bringToFront();
  await sidebar.getByRole('treeitem', {name:'a.md', exact:true}).click(); await ready();
  await waitForActivePath(page, fileA); await ready();
  const editor = page.locator('[data-document-tab][data-active=true] .document-editor');
  const save = async () => {
    await page.getByRole('button', {name:'Save', exact:true}).click();
    await page.locator('[data-testid="status"][data-operation="saved"]').waitFor({state:'attached'});
  };
  const checkSharedImage = async surface => {
    await surface.getByRole('link', {name:'shared image', exact:true}).hover();
    const image = surface.getByTestId('image-link-preview').locator('img');
    await expect(image).toHaveJSProperty('naturalWidth', 32);
    expect(await image.getAttribute('src')).not.toContain('&root=');
  };
  await checkSharedImage(page.locator('[data-document-tab][data-active=true]'));
  await editor.locator('p').filter({hasText:'Alpha.'}).click();
  await page.keyboard.press('End'); await page.keyboard.type(' HTTP saved.');
  // Cross-root Open retains A; single-tab close owns the work-loss dialog.
  await openPath(page, fileB);
  await page.getByRole('tab', {name:'a.md, Unsaved changes',exact:true}).click();
  check((await editor.innerText()).includes('HTTP saved.'), 'Cross-root Open lost A');
  await page.getByRole('button', {name:'Close a.md',exact:true}).click();
  await page.getByRole('dialog', {name:'Save changes to “a.md”?',exact:true}).getByRole('button', {name:'Cancel',exact:true}).click();
  await page.getByRole('dialog', {name:'Save changes to “a.md”?',exact:true}).waitFor({state:'detached'});
  check(await page.getByTestId('current-file').getAttribute('title') === fileA, 'Close Cancel lost the dirty session');
  await page.getByRole('button', {name:'Close a.md',exact:true}).click();
  await page.getByRole('dialog', {name:'Save changes to “a.md”?',exact:true}).getByRole('button', {name:'Save',exact:true}).click();
  await page.getByRole('dialog').waitFor({state:'detached'}); await ready();
  check(await page.getByTestId('current-file').getAttribute('title') === fileB, 'Close Save did not select the neighbour');
  await openPath(page, fileA);
  check((await editor.innerText()).includes('HTTP saved.'), 'Close Save did not persist through the real Host');
  // Closing can precede the final local-write receipt. A is then still an opened entry.
  const cardA = observerHome.getByRole('region', {name:'a.md', exact:true});
  const observedA = cardA.or(observerHome.getByRole('listitem').filter({hasText:'a.md'}));
  await observer.bringToFront();
  await observedA.getByRole('button', {name:'Remove from list'}).click();
  await expect(observedA).toHaveCount(0);
  await page.bringToFront();
  await editor.locator('p').filter({hasText:'Alpha.'}).click(); await page.keyboard.press('End');
  await page.keyboard.insertText(' 한글 😀 �');
  await expect(observedA).toHaveCount(0);
  await save();
  await expect(cardA).toContainText('Edited');
  await expect(observedA).toHaveCount(1);
  await observer.close();
  await page.bringToFront();
  await page.getByRole('button', {name:'File actions', exact:true}).click();
  await page.getByRole('menuitem', {name:'Reload', exact:true}).click(); await ready();
  check((await editor.innerText()).includes('HTTP saved.'), 'Root A Save survives Reload');
  check((await editor.innerText()).includes('한글 😀 �'), 'Valid Unicode survives repeated Save and Reload');
  await openPath(page, fileB);
  check((await editor.innerText()).includes('Beta.'), 'Root B opens independently');
  // Both roots' folders stay open; create in B's own section.
  const folderB = sidebar.locator(`[data-testid="folder"][data-root=${JSON.stringify(join(b, 'fixture'))}]`);
  check(await sidebar.getByTestId('folder').count() === 2, 'Opening a folder in another root adds it beside the first');
  await folderB.getByRole('button', {name:'More actions', exact:true}).click();
  await page.getByRole('menuitem', {name:'New folder…', exact:true}).click();
  await folderB.getByTestId('new-folder-name').fill('created');
  await folderB.getByTestId('new-folder-name').press('Enter');
  await folderB.getByRole('treeitem', {name:'created', exact:true}).waitFor();
  await folderB.getByRole('button', {name:'New document…', exact:true}).click();
  await page.getByTestId('new-file-name').fill('fresh');
  await folderB.getByTestId('new-file-name').press('Enter');
  await folderB.getByTestId('new-file-name').waitFor({state:'detached'});
  await ready();
  await editor.click(); await page.keyboard.type('Created over HTTP.');
  // Paste a genuine PNG file through the existing asset/insert path, without clipboard permissions.
  await editor.evaluate(async element => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 8;
    canvas.getContext('2d').fillRect(0, 0, 8, 8);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const data = new DataTransfer(); data.items.add(new File([blob], 'pasted.png', {type:'image/png'}));
    element.dispatchEvent(new ClipboardEvent('paste', {clipboardData:data, bubbles:true, cancelable:true}));
  });
  await page.locator('[data-document-tab][data-active=true]').getByTestId('figure-image').waitFor();
  await page.waitForFunction(() => { const image = document.querySelector('[data-document-tab][data-active=true] [data-testid="figure-image"]'); return image?.complete && image.naturalWidth === 8; });
  await save(); await page.getByRole('button', {name:'File actions', exact:true}).click();
  await page.getByRole('menuitem', {name:'Reload', exact:true}).click(); await ready();
  await page.waitForFunction(() => { const image = document.querySelector('[data-document-tab][data-active=true] [data-testid="figure-image"]'); return image?.complete && image.naturalWidth === 8; });
  const fresh = await page.getByTestId('current-file').getAttribute('title');
  const disk = await (await page.request.get(`${origin}/api/document?path=${encodeURIComponent(fresh)}`, { headers: { Connection: "close" } })).json();
  check(disk.source.includes('Created over HTTP.') && disk.source.includes('./assets/pasted.png'), 'Root B new file and portable image are on disk');
  const figure = page.locator('[data-document-tab][data-active=true] [data-block="figure"]');
  await figure.hover(); await figure.getByRole('button', {name:'Figure properties', exact:true}).click();
  await page.getByTestId('figure-editor').getByText('Advanced', {exact:true}).click();
  await page.getByTestId('figure-file-name').fill('http-image');
  await page.getByTestId('figure-alt').fill('HTTP renamed image');
  await page.getByTestId('figure-rename').click();
  await page.getByRole('dialog', {name:'Update image references?'}).getByRole('button', {name:/^Rename/}).click();
  await page.getByTestId('figure-editor').waitFor({state:'detached'});
  await save();
  await reloadDocument(page); await ready();
  const renamedDisk = await (await page.request.get(`${origin}/api/document?path=${encodeURIComponent(fresh)}`, { headers: { Connection: "close" } })).json();
  check(renamedDisk.source.includes('./assets/http-image.png') && renamedDisk.source.includes('HTTP renamed image'), 'Production HTTP Figure rename, properties, Save and Reload');
  await figure.getByTestId('figure-image').dblclick();
  await page.getByTestId('figure-alt').fill('Unapplied HTTP draft');
  await page.getByRole('tab', {name:/^a\.md(?:,|$)/}).focus(); await page.keyboard.press('Enter');
  await page.getByRole('tab', {name:'fresh.md, Unsaved changes',exact:true}).focus(); await page.keyboard.press('Enter');
  check(await page.getByTestId('figure-alt').inputValue() === 'Unapplied HTTP draft', 'Cross-root switching lost a property draft');
  check(await page.getByTestId('current-file').getAttribute('title') === fresh, 'Draft tab was replaced');
  await page.getByTestId('figure-alt').press('Escape');
  await openPath(page, fileA);
  // Another client commits using the same real API; the Editor's stale baseline must get 409.
  await editor.locator('p').filter({hasText:'Alpha.'}).click(); await page.keyboard.press('End'); await page.keyboard.type(' Kept local.');
  await page.getByRole('tab', {name:'a.md, Unsaved changes',exact:true}).waitFor();
  const loaded = await (await page.request.get(`${origin}/api/document?path=${encodeURIComponent(fileA)}`, { headers: { Connection: "close" } })).json();
  const external = await page.request.post(origin + '/api/document', { headers:{ Connection: "close", Origin:origin}, data:{
    path:fileA, revision:loaded.revision, base:{source:loaded.source}, paragraphs:[{path:[2], content:[{kind:'text', text:'Changed elsewhere.'}]}],
  } });
  check(external.status() === 200, 'Concurrent writer commits');
  await page.getByRole('button', {name:'Save', exact:true}).click();
  await page.locator('[data-testid="status"][data-operation="save-conflict"]').waitFor({state:'attached'});
  check((await editor.innerText()).includes('Kept local.'), '409 keeps local input');
  check((await (await page.request.get(`${origin}/api/document?path=${encodeURIComponent(fileA)}`, { headers: { Connection: "close" } })).json()).source.includes('Changed elsewhere.'), '409 preserves the other writer');
  await page.getByRole('button', {name:'File actions', exact:true}).click();
  await page.getByRole('menuitem', {name:'Reload', exact:true}).click();
  await page.getByRole('button', {name:'Discard and reload', exact:true}).click(); await ready();
  await editor.locator('p').filter({hasText:'Changed elsewhere.'}).waitFor();
  check(!(await editor.innerText()).includes('Kept local.'), 'Confirmed Reload replaces local input with disk content');
  // The media CSP also works in a real browser when an SVG is opened as a document.
  const media = await page.context().newPage();
  try {
    const svgUrl = `${origin}/document/unsafe.svg?path=${encodeURIComponent(fileA)}`;
    expectChildErrors(media, svgUrl);
    await media.goto(svgUrl);
    check(await media.evaluate(() => window.__litzioSVG) !== true, 'A directly opened SVG cannot execute with app authority');
  } finally { await media.close(); }
  // Declared resources one folder above the document are read inside the fixed Root.
  const bibFile = join(a, 'fixture', 'bibliography.md');
  await openPath(page, bibFile);
  const refs = page.locator('[data-document-tab][data-active=true]').getByTestId('bibliography');
  const readBibDocument = async () => (await (await page.request.get(`${origin}/api/document?path=${encodeURIComponent(bibFile)}`, { headers: { Connection: "close" } })).json()).source;
  const bibSource = await readBibDocument(), bibHash = bibliographyFixture.hash();
  const expected = bibliographyFixture.report(bibSource, bibliographyFixture.read()).references.map(r => r.text);
  const actual = await refs.locator('li[data-key]').evaluateAll(rows => rows.map(row => `${row.querySelector('.bibliography-number').textContent} ${row.querySelector('div > span').textContent}`));
  check(JSON.stringify(actual) === JSON.stringify(expected), 'Production bundle and Node share bibliography output');
  await save();
  check(bibliographyFixture.hash() === bibHash && !(await readBibDocument()).includes('Control Study'), 'HTTP Save leaves bibliography unchanged and derived output absent');
  bibliographyFixture.change('updated');
  check((await refs.innerText()).includes('Control Study'), 'HTTP open snapshot remains stable');
  await reloadDocument(page); await ready();
  check((await refs.innerText()).includes('Updated Study'), 'HTTP Reload sees external bibliography changes');
  bibliographyFixture.change('restore');
  if (screenshots) await page.screenshot({path:'tmp/http-host-capture/saved-document.png'});
  await sidebar.getByRole('treeitem',{name:'reading.pdf',exact:true}).dblclick();
  await page.locator('.pdf-viewer .textLayer').first().getByText('Selectable PDF text',{exact:true}).waitFor();
  check(await page.locator('.pdf-viewer canvas').first().evaluate(el => el.width > 0), 'Production CSP permits the bundled PDF worker and rendered pages');
  const mainTab = page.getByRole('tab', {name:/^a\.md(?:,|$)/});
  const detach = async () => {
    await mainTab.click({button:'right'});
    const popup = page.waitForEvent('popup');
    await page.getByRole('menuitem', {name:'Move to new window', exact:true}).click();
    const child = await popup;
    await expect(child.getByRole('tab')).toHaveCount(1);
    await expect(mainTab).toHaveCount(0);
    return child;
  };
  const figureReference = join(a, 'fixture', 'figure-reference.md');
  await openPath(page, figureReference);
  await expect(editor.getByTestId('figure-image')).toHaveAttribute('alt', 'Saved image');
  const child = await detach();
  const childEditor = child.locator('.document-editor');
  const childTab = child.getByRole('tab', {name:/^a\.md(?:,|$)/});
  try {
    const initialTheme = await child.locator('html').getAttribute('data-theme');
    const nextTheme = initialTheme === 'dark' ? 'light' : 'dark';
    const mode = page.getByRole('button', {name:/^Color mode:/});
    const secondMain = await page.context().newPage();
    try {
      await secondMain.goto(origin);
      await secondMain.getByTestId('activity-bar').locator('[data-open-settings]').click();
      const themeSelect = secondMain.getByTestId('theme');
      await expect(themeSelect).toHaveValue(initialTheme);
      if (screenshots) {
        await child.setViewportSize({width:1440, height:900});
        await child.screenshot({path:'tmp/http-host-capture/2264-before-theme-change-1440.png'});
      }
      await mode.click();
      await expect(child.locator('html')).toHaveAttribute('data-theme', nextTheme);
      await expect(themeSelect).toHaveValue(nextTheme);
      if (screenshots) await child.screenshot({path:'tmp/http-host-capture/2264-after-theme-change-1440.png'});
      await themeSelect.selectOption(initialTheme);
      await expect(page.locator('html')).toHaveAttribute('data-theme', initialTheme);
      await expect(child.locator('html')).toHaveAttribute('data-theme', initialTheme);

      const language = secondMain.getByTestId('ui-language');
      await language.selectOption('ko');
      await expect(child.locator('html')).toHaveAttribute('lang', 'ko');
      await language.selectOption('en');
      await expect(child.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    } finally { await secondMain.close(); }
    await expect(child.getByTestId('sidebar')).toHaveCount(0);
    await expect(child.locator('.notification-center button').first()).toBeVisible();
    await child.setViewportSize({width:1440, height:900});
    const outline = child.getByRole('button', {name:'Outline', exact:true});
    const panel = child.getByTestId('document-panel');
    const mainPanelWasOpen = await page.getByTestId('document-panel').isVisible();
    await expect(panel).toBeHidden();
    await outline.click();
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('tablist').getByRole('tab')).toHaveCount(3);
    await child.setViewportSize({width:640, height:812});
    await expect(panel).toHaveClass(/document-panel--overlay/);
    await child.setViewportSize({width:1440, height:900});
    await expect(panel).not.toHaveClass(/document-panel--overlay/);
    await outline.click();
    await expect(panel).toBeHidden();
    check(await page.getByTestId('document-panel').isVisible() === mainPanelWasOpen, 'A detached window keeps its own panel state');
    await expect.poll(() => child.locator('.document-scroll').evaluate(scroll => {
      const header = document.querySelector('.app-header').getBoundingClientRect();
      return header.top === 0 && scroll.getBoundingClientRect().top >= header.bottom;
    })).toBe(true);
    await checkSharedImage(child);
    await childEditor.getByText('Changed elsewhere.', {exact:true}).click();
    await child.keyboard.press('End');
    await child.keyboard.type(' Saved in the new window.');
    await expect(childTab).toHaveAccessibleName(/Unsaved changes/);
    await child.getByTestId('save').click();
    await expect(childTab).not.toHaveAccessibleName(/Unsaved changes/);
    const saved = await (await child.request.get(`${origin}/api/document?path=${encodeURIComponent(fileA)}`, {headers:{Connection:'close'}})).json();
    check(saved.source.includes('Saved in the new window.'), 'Detached Save commits to the original file over HTTP');
    await child.evaluate(() => {
      const focus = window.focus.bind(window);
      window.focus = () => { document.body.dataset.focusRequested = 'yes'; focus(); };
    });
    await sidebar.getByRole('treeitem', {name:'a.md', exact:true}).dblclick();
    await expect(child.locator('body')).toHaveAttribute('data-focus-requested', 'yes');
    await expect(mainTab).toHaveCount(0);
    httpHostFixture.moveDocument(true);
    try {
      await child.locator('body').evaluate(body => delete body.dataset.focusRequested);
      const folderA = sidebar.locator(`[data-testid="folder"][data-root=${JSON.stringify(join(a, 'fixture'))}]`);
      await folderA.getByRole('button', {name:'New document…', exact:true}).click();
      const newName = folderA.getByTestId('new-file-name');
      await newName.fill('a');
      await newName.press('Enter');
      await expect(page.getByTestId('new-file-name')).toHaveAccessibleDescription(/already open in another window/);
      await expect(child.locator('body')).toHaveAttribute('data-focus-requested', 'yes');
      await expect(mainTab).toHaveCount(0);
      const missing = await page.request.get(`${origin}/api/document?path=${encodeURIComponent(fileA)}`, {headers:{Connection:'close'}});
      expect(missing.ok()).toBe(false);
      await newName.press('Escape');
    } finally { httpHostFixture.moveDocument(false); }
    await childEditor.getByRole('link', {name:'the bibliography', exact:true}).click({modifiers:['ControlOrMeta']});
    await expect(page.getByRole('tab', {name:'bibliography.md', exact:true})).toHaveAttribute('aria-selected', 'true');
    await expect(child.getByRole('tab')).toHaveCount(1);
    await childEditor.getByText(/Saved in the new window/).click();
    await child.keyboard.press('End');
    await child.keyboard.type(' Returned unsaved.');
    await child.keyboard.press('Enter');
    await child.keyboard.type('/figure');
    await child.getByRole('menu', {name:'Insert block'}).getByRole('menuitem', {name:'Figure', exact:true}).click();
    await child.getByTestId('figure-no-content').dblclick();
    await child.getByTestId('figure-image-url').fill('./x.png');
    await child.getByTestId('figure-alt').fill('Diagram added in the other window');
    await child.getByTestId('figure-apply').click();
    await expect(child.getByTestId('figure-image')).toHaveAttribute('alt', 'Diagram added in the other window');
    await expect(childTab).toHaveAccessibleName(/Unsaved changes/);
    const childImage = child.getByTestId('figure-image');
    const appliedImage = await childImage.getAttribute('src');
    expect(appliedImage).toContain('x.png');
    const preview = name => page.request.get(`${origin}/api/file-preview?root=${encodeURIComponent(a)}&path=${encodeURIComponent(join(a, 'fixture', name))}`, {headers:{Connection:'close'}});
    if (screenshots) {
      await page.setViewportSize({width:1440, height:900});
      const lightMode = page.getByRole('button', {name:'Color mode: Light', exact:true});
      if (await lightMode.isVisible()) await lightMode.click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    }
    await page.getByRole('tab', {name:'figure-reference.md', exact:true}).click();
    await editor.getByTestId('figure-image').dblclick();
    const referenceForm = page.getByTestId('figure-editor');
    await referenceForm.getByText('Advanced', {exact:true}).click();
    await referenceForm.getByTestId('figure-file-name').fill('y');
    await referenceForm.getByTestId('figure-alt').fill('Unapplied alt text');
    if (screenshots) await page.screenshot({path:'tmp/http-host-capture/2222-figure-rename-before-1440-dark.png'});
    await referenceForm.getByTestId('figure-rename').click();
    const figureRefusal = /Save the document in the other window or return it to the main window/;
    await expect(referenceForm.getByTestId('figure-apply')).toHaveAccessibleDescription(figureRefusal);
    await expect(page.getByRole('alert').filter({hasText:figureRefusal})).toBeVisible();
    expect((await preview('x.png')).ok()).toBe(true);
    expect((await preview('y.png')).ok()).toBe(false);
    await expect(childImage).toHaveAttribute('src', appliedImage);
    await expect(referenceForm.getByTestId('figure-file-name')).toHaveValue('y');
    await expect(referenceForm.getByTestId('figure-alt')).toHaveValue('Unapplied alt text');
    if (screenshots) await page.screenshot({path:'tmp/http-host-capture/2222-figure-rename-refusal-1440-dark.png'});
    await referenceForm.getByTestId('figure-alt').press('Escape');
    if (screenshots) await page.getByRole('button', {name:'Color mode: Dark', exact:true}).click();
    await page.getByRole('tab', {name:'bibliography.md', exact:true}).click();
    await sidebar.getByRole('treeitem', {name:'x.png', exact:true}).click({button:'right'});
    await page.getByRole('menuitem', {name:'Rename…', exact:true}).click();
    const rename = sidebar.getByRole('textbox', {name:'File name', exact:true});
    await rename.fill('renamed-diagram');
    await rename.press('Enter');
    await expect(rename).toHaveAccessibleDescription(/Save the document in the other window or return it to the main window/);
    const unchanged = await preview('x.png');
    expect(unchanged.ok()).toBe(true);
    await rename.press('Escape');
    await childTab.click({button:'right'});
    await clickAndWaitForPageClose(child.getByRole('menuitem', {name:'Return to main window', exact:true}));
    await expect(mainTab).toHaveAccessibleName(/Unsaved changes/);
    await expect(editor).toContainText('Returned unsaved.');
  } finally { if (!child.isClosed()) await child.close(); }
  const closeChild = await detach();
  try {
    await closeChild.getByRole('button', {name:'Close a.md', exact:true}).click();
    const confirmation = closeChild.getByRole('dialog');
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole('button', {name:'Cancel', exact:true}).click();
    await expect(closeChild.getByRole('tab')).toHaveAccessibleName(/Unsaved changes/);
    await closeChild.getByRole('button', {name:'Close a.md', exact:true}).click();
    await clickAndWaitForPageClose(confirmation.getByRole('button', {name:"Don't save", exact:true}));
    await expect(mainTab).toHaveCount(0);
  } finally { if (!closeChild.isClosed()) await closeChild.close(); }
  await openPath(page, fileA);
  const restartingChild = await detach();
  try {
    const closed = restartingChild.waitForEvent('close');
    await page.reload();
    await expect(mainTab).toBeVisible();
    await closed;
  } finally { if (!restartingChild.isClosed()) await restartingChild.close(); }
  // Model the browser APIs exposed on plain LAN HTTP while still using the real Host.
  const plainHttpProbe = await page.context().addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'locks', {value:undefined, configurable:true});
    Object.defineProperty(Crypto.prototype, 'randomUUID', {value:undefined, configurable:true});
  });
  try {
    await page.reload();
    await expect(mainTab).toBeVisible();
    const survivingChild = await detach();
    const reopened = await page.context().newPage();
    try {
      await survivingChild.evaluate(() => { window.focus = () => { document.body.dataset.focusRequested = 'yes'; }; });
      await reopened.goto(`${origin}/?path=${encodeURIComponent(fileA)}`);
      await expect(survivingChild.locator('body')).toHaveAttribute('data-focus-requested', 'yes');
      const reopenedTab = reopened.getByRole('tab', {name:/^a\.md(?:,|$)/});
      await expect(reopenedTab).toHaveCount(0);
      await survivingChild.close();
      await reopened.reload();
      await expect(reopenedTab).toBeVisible();
    } finally {
      await reopened.close();
      if (!survivingChild.isClosed()) await survivingChild.close();
    }
  } finally { await plainHttpProbe.dispose(); }
  const unsupportedWindowProbe = await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'locks', {value:undefined, configurable:true});
    Object.defineProperty(window, 'SharedWorker', {value:undefined, configurable:true});
  });
  try {
    await page.goto(`${origin}/?path=${encodeURIComponent(fileA)}`);
    await expect(mainTab).toBeVisible();
    if (screenshots) await page.setViewportSize({width:1440, height:900});
    await mainTab.click({button:'right'});
    const unavailableMove = page.getByRole('menuitem', {name:'Move to new window', exact:true});
    await expect(unavailableMove).toBeDisabled();
    await unavailableMove.hover();
    await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText('This browser does not support moving tabs to another window.');
    if (screenshots) await page.screenshot({path:'tmp/http-host-capture/2222-move-unavailable-1440.png'});
    await page.keyboard.press('Escape');
  } finally { await unsupportedWindowProbe.dispose(); }
  if (screenshots) {
    for (const theme of ['light', 'dark']) {
      await page.evaluate(({prefix, theme}) => {
        localStorage.setItem(prefix + '.uiLanguage', 'ko');
        localStorage.setItem(prefix + '.theme', theme);
      }, {prefix:brand.storagePrefix, theme});
      await page.goto(`${origin}/?path=${encodeURIComponent(fileA)}`);
      await page.setViewportSize({width:1440, height:900});
      await expect(mainTab).toBeVisible();
      await page.screenshot({path:`tmp/http-host-capture/2221-primary-1440-${theme}.png`});
      await mainTab.click({button:'right'});
      const item = page.getByRole('menuitem', {name:'새 창으로 옮기기', exact:true});
      await expect(item).toBeEnabled();
      if (theme === 'light') await page.screenshot({path:'tmp/http-host-capture/2221-tab-menu-1440-light.png'});
      const popup = page.waitForEvent('popup');
      await item.click();
      const detached = await popup;
      try {
        await detached.setViewportSize({width:1440, height:900});
        await expect(detached.locator('.document-editor')).toContainText('Saved in the new window.');
        if (theme === 'light') {
          await detached.getByRole('button', {name:'개요', exact:true}).click();
          await expect(detached.getByTestId('document-panel')).toBeVisible();
        }
        await detached.screenshot({path:`tmp/http-host-capture/2221-detached-1440-${theme}.png`});
        if (theme === 'dark') {
          for (const size of [{width:640, height:812}, {width:1920, height:1080}]) {
            await detached.setViewportSize(size);
            await detached.screenshot({path:`tmp/http-host-capture/2221-detached-${size.width}-dark.png`});
          }
        }
      } finally { await detached.close(); }
    }
  }
  return {twoRoots:true, sourceSaveReload:true, newFileAndFolder:true, imageSaveReload:true, draftProtection:true, realConflict:true, mediaSandbox:true, detachedDocument:true, secureContext};
}
