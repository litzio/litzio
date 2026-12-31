// Choose a folder, expand it as a tree in the sidebar and open its documents; unsaved work blocks switching.
async (page, { openFolderPicker, waitForActivePath, folderFixture, expect, screenshots = false } = {}) => {
  const resizeViewport = async dimensions => {
    await page.setViewportSize(dimensions);
    // Wait for the actual responsive shell commit before deciding whether to expand.
    await expect.poll(()=>page.locator('.app-shell').evaluate(n=>n.classList.contains('app-shell--navigation-overlay'))).toBe(dimensions.width<1100);
  };
  await page.clock.install();
  await page.unrouteAll();
  await page.locator('[data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
  await page.evaluate(() => localStorage.removeItem("litzio.recentFolders.v2"));
  await page.reload();
  const ready = () => page.locator('[data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
  await ready();
  // #1455: entering the shared narrow navigation layout starts closed; expansion must
  // leave the document geometry unchanged. The wide explicit choice survives round trips.
  const explorerToggle = page.locator('[data-activity-id="explorer"]');
  await resizeViewport({width:1440,height:900});
  await expect(explorerToggle).toHaveAttribute('aria-expanded','true');
  await explorerToggle.click();
  await resizeViewport({width:640,height:900});
  await expect(explorerToggle).toHaveAttribute('aria-expanded','false');
  const mainBox = await page.locator('.app-main').boundingBox();
  await explorerToggle.click();
  await expect(page.locator('.sidebar--overlay')).toBeVisible();
  await expect.poll(() => page.locator('.app-main').boundingBox()).toEqual(mainBox);
  // The overlay opens beside the always-visible Activity bar, which keeps its full width.
  const barBox = await page.getByTestId('activity-bar').boundingBox();
  expect(barBox.x).toBe(0);
  expect((await page.locator('.sidebar--overlay').boundingBox()).x).toBe(barBox.width);
  // Activity bar pointer use is not an outside pointer for the overlay.
  await page.getByTestId('activity-bar').locator('.activity-bar-screens').click();
  await expect(page.locator('.sidebar--overlay')).toBeVisible();
  await page.locator('.sidebar--overlay').locator('button').first().focus();
  await page.keyboard.press('Escape');
  await expect(explorerToggle).toHaveAttribute('aria-expanded','false');
  await expect(explorerToggle).toBeFocused();
  await explorerToggle.click();
  await page.locator('.app-brand').click();
  await expect(explorerToggle).toHaveAttribute('aria-expanded','false');
  await resizeViewport({width:1440,height:900});
  await expect(explorerToggle).toHaveAttribute('aria-expanded','false');
  await explorerToggle.click();
  await resizeViewport({width:1099,height:900});
  await expect(explorerToggle).toHaveAttribute('aria-expanded','false');
  await resizeViewport({width:1100,height:900});
  await expect(explorerToggle).toHaveAttribute('aria-expanded','true');
  await resizeViewport({width:640,height:900});
  await page.reload();
  await ready();
  await expect(explorerToggle).toHaveAttribute('aria-expanded','false');
  await resizeViewport({width:1440,height:900});
  const origin = page.url().split('/').slice(0, 3).join('/');
  const defaultPath = (await (await page.request.get(`${origin}/api/document`, { headers: { Connection: "close" } })).json()).path;
  const sep = defaultPath.includes('\\') ? '\\' : '/';
  const root = defaultPath.split(sep).slice(0, -4).join(sep);
  const folder = [root, 'tmp', 'folder-navigation'].join(sep);
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const section = page.getByTestId('folder');
  const items = () => section.locator('.sidebar-tree-item').allInnerTexts();
  const item = name => section.getByRole('button', {name, exact:true});
  const row = name => section.getByRole('treeitem', {name, exact:true});
  const focusedRow = () => page.evaluate(() => document.activeElement?.querySelector('.sidebar-tree-name')?.textContent);
  const folderMenu = async name => {
    await item('More actions').click();
    await page.getByRole('menuitem', {name, exact:true}).click();
  };
  const current = async () => (await page.getByTestId('current-file').getAttribute('title')).split(sep).pop();
  const result = {};
  let createRequests = 0;
  const folderRequests = [];
  page.on('request', request => {
    if (request.method() === 'PUT' && request.url().split('?')[0] === `${origin}/api/document`) createRequests++;
    if (request.url().startsWith(`${origin}/api/folder?`)) folderRequests.push(queryPath(request.url()));
  });
  const dialog = page.getByRole('dialog');
  const field = page.getByTestId('folder-path');
  const open = page.getByTestId('folder-open');
  const option = name => dialog.getByRole('option', {name, exact:true});
  const editPath = async () => { if (!await field.isVisible()) await dialog.getByRole('button', {name:'Edit path',exact:true}).click(); };
  const enterFolder = async path => { await editPath(); await field.fill(path + sep); };
  // The `path` query parameter of a Host request (the scenario runs without the URL global).
  const queryPath = url => {
    const part = (url.split('?')[1] ?? '').split('&').find(item => item.startsWith('path='));
    return part === undefined ? null : decodeURIComponent(part.slice('path='.length).replace(/\+/g, ' '));
  };

  const requestedFolder = url => queryPath(url) ?? "";
  const sidebar = page.getByTestId('sidebar');
  const bar = page.getByTestId('activity-bar');
  const openFolder = sidebar.getByRole('button', {name:'Open folder…', exact:true});
  const headerPositions = new Map();
  const captureMetadata = [];
  const checkSidebarEntry = async state => {
    const content = sidebar.locator('#sidebar-files');
    const box = await content.boundingBox();
    await content.click({button:'right', position:{x:box.width / 2, y:box.height - 8}});
    const context = page.locator('[data-slot="context-menu-content"]');
    await context.waitFor();
    const labels = await context.getByRole('menuitem').allTextContents();
    assert(labels.includes('Open folder…'), 'Blank area offers Open folder');
    assert(state === 'one' ? labels.includes('New document…') && labels.includes('Close folder') : labels.length === 1,
      `Blank area actions match folder count: ${state}: ${labels}`);
    await page.keyboard.press('Escape');
    if (state !== 'empty') {
      await section.first().locator('.sidebar-folder-name').click({button:'right'});
      await context.waitFor();
      assert((await context.getByRole('menuitem').allTextContents()).includes('New document…'), 'Root header offers creation');
      const disclosure = section.first().locator('.sidebar-folder-toggle');
      const wasCollapsed = await disclosure.getAttribute('aria-expanded') === 'false';
      await context.getByRole('menuitem', {name:'New folder…', exact:true}).click();
      const input = section.first().getByRole('textbox', {name:'New folder name', exact:true});
      await expect(input).toBeFocused();
      await input.press('Escape');
      if (wasCollapsed) await disclosure.click();
    }
    for (const width of [1440, 1024, 640]) {
      await resizeViewport({width, height:812});
      if (screenshots && width !== 1024) {
        await page.evaluate(async width => {
          const { i18n } = await import('/src/i18n.ts');
          const { applyTheme } = await import('/src/theme.ts');
          await i18n.changeLanguage(width === 640 ? 'ko' : 'en');
          await applyTheme(width === 640 ? 'dark' : 'light');
          await document.fonts.ready;
        }, width);
        const blank = sidebar.locator('#sidebar-files');
        const rect = await blank.boundingBox();
        await blank.click({button:'right', position:{x:rect.width / 2, y:rect.height - 8}});
        await context.waitFor();
        await page.screenshot({path:`tmp/picker-capture/context-blank-${state}-${width}.png`});
        await page.keyboard.press('Escape');
        if (state !== 'empty') {
          await section.first().locator('.sidebar-folder-name').click({button:'right'});
          await context.waitFor();
          await page.screenshot({path:`tmp/picker-capture/context-header-${state}-${width}.png`});
          await page.keyboard.press('Escape');
        }
      }
      if (screenshots && width !== 1024) await page.evaluate(async () => {
        const { i18n } = await import('/src/i18n.ts');
        const { applyTheme } = await import('/src/theme.ts');
        await i18n.changeLanguage('en'); await applyTheme('light');
      });
      const expand = bar.getByRole('button', {name:'Expand Explorer', exact:true});
      if (await expand.isVisible()) await expand.click();
      await bar.getByRole('button', {name:'Collapse Explorer', exact:true}).waitFor();
      const header = sidebar.locator(':scope > .panel-header');
      assert(await header.getByRole('button').count() === 0 && await header.innerText() === 'Explorer',
        `Explorer header contains only its name; the Activity bar owns collapse: ${state}, ${width}px`);
      const entry = state === 'empty' ? openFolder : section.first().getByRole('button', {name:'More actions', exact:true});
      const collapse = bar.getByRole('button', {name:'Collapse Explorer', exact:true});
      // Cancel can finish before the closing modal releases pointer interception.
      // Judge the same hit geometry only after the user's next click is actionable.
      await collapse.click({trial:true});
      const geometry = await collapse.evaluate(button => {
        const rect = button.getBoundingClientRect();
        const bar = button.closest('.activity-bar').getBoundingClientRect();
        const style = getComputedStyle(document.documentElement);
        const rem = parseFloat(style.fontSize);
        return {x:rect.x - bar.x, y:rect.y - bar.y, width:rect.width, height:rect.height,
          target:parseFloat(style.getPropertyValue('--size-control-compact')) * rem,
          icon:button.querySelector('svg').getBoundingClientRect().width,
          iconTarget:(parseFloat(style.getPropertyValue('--size-icon-slot')) + parseFloat(style.getPropertyValue('--space-1'))) * rem,
          inside:rect.left >= bar.left && rect.right <= bar.right,
          reachable:button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)),
          overflow:document.documentElement.scrollWidth > innerWidth};
      });
      assert(geometry.reachable && !geometry.overflow && geometry.inside && geometry.width >= geometry.target && geometry.height >= geometry.target && geometry.icon === geometry.iconTarget,
        `Activity bar Explorer item must fit and remain reachable: ${JSON.stringify(geometry)}`);
      const previous = headerPositions.get(width);
      assert(!previous || JSON.stringify(previous) === JSON.stringify(geometry), `Folder count moved the header entry at ${width}px`);
      headerPositions.set(width, geometry);
      if (screenshots && width !== 1024) {
        const sectionToggle = section.first().getByRole('button', {name:/^(Collapse|Expand) folder /});
        const wasCollapsed = state !== 'empty' && await sectionToggle.getAttribute('aria-expanded') === 'false';
        if (wasCollapsed) await sectionToggle.click();
        const environment = await page.evaluate(async () => {
          await document.fonts.ready; document.querySelector('.document-scroll[data-active="true"]').scrollTo(0, 0); document.activeElement?.blur();
          return {viewport:[innerWidth, innerHeight], dpr:devicePixelRatio, zoom:visualViewport.scale,
            cssZoom:getComputedStyle(document.documentElement).zoom, font:getComputedStyle(document.querySelector('.sidebar > .panel-header h2')).fontFamily,
            scroll:[scrollX, document.querySelector('.document-scroll[data-active="true"]').scrollTop], language:document.documentElement.lang,
            rootNameWidth:document.querySelector('.sidebar-folder-name .sidebar-tree-name')?.getBoundingClientRect().width};
        });
        await page.mouse.move(width - 2, 2);
        await page.screenshot({path:`tmp/picker-capture/sidebar-after-${state}-${width}.png`});
        captureMetadata.push({state, ...environment});
        if (state !== 'empty') {
          await sectionToggle.click();
          await page.evaluate(() => document.activeElement?.blur());
          await page.mouse.move(width - 2, 2);
          await page.screenshot({path:`tmp/picker-capture/sidebar-collapsed-${state}-${width}.png`});
          if (!wasCollapsed) await sectionToggle.click();
        }
      }
      if (state !== 'empty') {
        const disclosure = section.first().getByRole('button', {name:/^(Collapse|Expand) folder /});
        const collapsedForComparison = await disclosure.getAttribute('aria-expanded') === 'false';
        if (collapsedForComparison) await disclosure.click();
        const headings = await section.evaluateAll(sections => sections.map((element, index) => {
          const header = element.querySelector('.sidebar-folder-header').getBoundingClientRect();
          const toggle = element.querySelector('.sidebar-folder-toggle').getBoundingClientRect();
          const actions = element.querySelector('.sidebar-folder-actions').getBoundingClientRect();
          const root = element.querySelector('.sidebar-folder-name');
          const child = sections.flatMap(section => [...section.querySelectorAll('.sidebar-tree-item[aria-expanded]')])[0];
          const ownChild = element.querySelector('.sidebar-tree-item');
          const rootStyle = getComputedStyle(root), childStyle = getComputedStyle(child);
          const indent = parseFloat(rootStyle.getPropertyValue('--space-sidebar-tree-indent')) * parseFloat(getComputedStyle(document.documentElement).fontSize);
          return {sameRow:Math.abs(toggle.top - actions.top) < 1, rightAligned:Math.abs(actions.right - header.right) < 1,
            noHeadingGap:!ownChild || !ownChild.getBoundingClientRect().height || ownChild.getBoundingClientRect().top === header.bottom,
            noSectionGap:index === 0 || element.getBoundingClientRect().top === sections[index - 1].getBoundingClientRect().bottom,
            sameTypography:['fontSize', 'fontWeight', 'lineHeight', 'color'].every(key => rootStyle[key] === childStyle[key]),
            sameHeight:root.getBoundingClientRect().height === child.getBoundingClientRect().height,
            childIndent:child.querySelector('.sidebar-tree-chevron').getBoundingClientRect().left - root.querySelector('.sidebar-tree-chevron').getBoundingClientRect().left === indent,
            folderIconsAligned:[root, child].every(row => {
              const disclosure = row.querySelector('.sidebar-tree-chevron').getBoundingClientRect();
              const icon = row.querySelector('.sidebar-tree-icon')?.getBoundingClientRect();
              const name = row.querySelector('.sidebar-tree-name').getBoundingClientRect();
              return icon && icon.left >= disclosure.right && name.left >= icon.right &&
                Math.abs(icon.top + icon.height / 2 - name.top - name.height / 2) < 1;
            }),
            sameIconSize:root.querySelector('.sidebar-tree-chevron svg').getBoundingClientRect().width === child.querySelector('.sidebar-tree-chevron svg').getBoundingClientRect().width};
        }));
        assert(headings.every(heading => heading.sameRow && heading.rightAligned && heading.noHeadingGap && heading.noSectionGap && heading.sameTypography && heading.sameHeight && heading.childIndent && heading.folderIconsAligned && heading.sameIconSize),
          `Folder identity and actions must share the first row: ${state}/${width}px ${JSON.stringify(headings)}`);
        if (state === 'one' && width !== 1024) {
          const header = section.first().locator('.sidebar-folder-header');
          const name = header.locator('.sidebar-tree-name');
          const child = section.locator('.sidebar-tree-item[aria-expanded]').first();
          await page.mouse.move(600, 800);
          const before = await name.boundingBox();
          const rest = await header.evaluate(node => getComputedStyle(node).backgroundColor);
          await child.hover();
          const childHover = await child.evaluate(node => getComputedStyle(node).backgroundColor);
          await name.hover();
          const rootHover = await header.evaluate(node => getComputedStyle(node).backgroundColor);
          const after = await name.boundingBox();
          assert(rootHover === childHover && rootHover !== rest,
            `Root hover must match child folder: ${JSON.stringify({rest, rootHover, childHover})}`);
          assert(JSON.stringify(before) === JSON.stringify(after), 'Root hover must move text by 0px');
        }
        if (collapsedForComparison) await disclosure.click();
        assert(await openFolder.count() === 0, 'Opened folders use their menu instead of a second Open entry');
        assert(await section.first().getByRole('button', {name:'New document…', exact:true}).getAttribute('title') === 'New document…', 'New document has one consistent name');
      }
      await entry.focus();
      await page.keyboard.press('Enter');
      if (state !== 'empty') {
        await page.getByRole('menuitem', {name:'Open folder…', exact:true}).focus();
        await page.keyboard.press('Enter');
      }
      await editPath();
      await field.waitFor();
      if (state === 'one' && width === 640) {
        await field.fill(folder);
        await open.click();
      } else if (width === 1024) {
        await dialog.getByRole('button', {name:'Cancel', exact:true}).click();
      } else {
        await field.press('Escape');
        await page.keyboard.press('Escape');
      }
      await dialog.waitFor({state:'detached'});
      assert(await entry.evaluate(node => node === document.activeElement), `Folder picker must restore focus at ${width}px`);
    }
    await resizeViewport({width:1280, height:720});
    // Each menu acts only on its own folder, and Escape returns to its surviving trigger.
    for (const more of await section.getByRole('button', {name:'More actions', exact:true}).all()) {
      await more.click();
      await page.getByRole('menuitem', {name:'Close folder', exact:true}).waitFor();
      await page.getByRole('menu').and(page.locator(':focus-within')).waitFor();
      if (screenshots && state === 'one') await page.screenshot({path:'tmp/picker-capture/folder-refresh-menu.png'});
      assert(JSON.stringify(await page.getByRole('menuitem').allInnerTexts()) === JSON.stringify(['New folder…', 'Open folder…', 'Copy path', 'Copy relative path', 'Refresh', 'Close folder']), 'Folder menu must order creation before folder management');
      await page.keyboard.press('Escape');
      await page.getByRole('menu').waitFor({state:'detached'});
      assert(await more.evaluate(node => node === document.activeElement), 'Folder menu Escape must restore focus');
    }
    if (state === 'several') for (const width of [1440, 640]) {
      await resizeViewport({width, height:720});
      if(await explorerToggle.getAttribute('aria-expanded') === 'false') await explorerToggle.click();
      // Docking changes the TopBar's width after the media-query state update. Do not
      // cache coordinates from the preceding layout for the one-physical-click check.
      await page.getByTestId('document-panel').waitFor({state:width >= 1424 ? 'visible' : 'hidden'});
      // One physical click must switch open menus; an overlay must not consume it.
      const first = section.first().getByRole('button', {name:'More actions', exact:true, includeHidden:true});
      const second = section.nth(1).getByRole('button', {name:'More actions', exact:true, includeHidden:true});
      const fileMenu = page.getByRole('button', {name:'File actions', exact:true, includeHidden:true});
      const fileTarget = await fileMenu.boundingBox(), secondTarget = await second.boundingBox();
      await first.click(); await page.getByRole('menuitem', {name:'New folder…', exact:true}).waitFor();
      // These targets remain visibly outside the preceding popup, not underneath its menu items.
      await page.mouse.click(fileTarget.x + fileTarget.width / 2, fileTarget.y + fileTarget.height / 2);
      await page.getByRole('menuitem', {name:'Reload', exact:true}).waitFor();
      assert(await fileMenu.getAttribute('aria-expanded') === 'true' && await first.getAttribute('aria-expanded') === 'false',
        'A single click switches from a folder menu to File actions');
      await page.mouse.click(secondTarget.x + secondTarget.width / 2, secondTarget.y + secondTarget.height / 2);
      await page.getByRole('menuitem', {name:'New folder…', exact:true}).waitFor();
      assert(await second.getAttribute('aria-expanded') === 'true' && await fileMenu.getAttribute('aria-expanded') === 'false',
        'A single click switches from File actions to the other folder menu');
      assert(await page.getByRole('menu').count() === 1, 'Menu switching leaves exactly the requested menu open');
      await page.getByRole('menu').and(page.locator(':focus-within')).waitFor();
      await page.keyboard.press('Escape'); await page.getByRole('menu').waitFor({state:'hidden'});
    }
    await resizeViewport({width:1280, height:720});
  };
  await checkSidebarEntry('empty');

  // Folder browsing never changes the sidebar or the open document until Open.
  await openFolderPicker(page);
  const home = dialog.getByRole('button', {name:'Home', exact:true});
  await home.waitFor();
  const homePath = await home.getAttribute('title');
  await home.click();
  await editPath();
  assert(await field.inputValue() === (homePath.endsWith(sep) ? homePath : homePath + sep), 'Home starts at the Host home folder');
  result.startsFromHostPlace = true;
  await enterFolder(folder);
  await option('guides').waitFor();
  await field.press('Enter');
  await expect(dialog.getByRole('listbox')).toBeFocused();
  await expect(option('guides')).toHaveAttribute('aria-selected', 'false');
  await expect(option('guides')).toHaveAttribute('data-active', 'true');
  const focusStyle = await dialog.getByRole('listbox').evaluate(list => ({
    list:getComputedStyle(list).boxShadow,
    row:getComputedStyle(list.querySelector('[data-active=true]')).boxShadow,
  }));
  assert(focusStyle.list === 'none' && focusStyle.row !== 'none', 'Keyboard focus belongs to the active row, not the whole list');
  const alignment = await dialog.evaluate(dialog => {
    const textBox = element => { const range=document.createRange();range.selectNodeContents(element);return range.getBoundingClientRect(); };
    const headers=dialog.querySelectorAll('[role=columnheader] button');
    const date=dialog.querySelector('.folder-picker-date').getBoundingClientRect();
    const size=dialog.querySelector('.folder-picker-size').getBoundingClientRect();
    return {date:Math.abs(textBox(headers[1]).left-date.left),size:Math.abs(textBox(headers[2]).right-size.right)};
  });
  assert(alignment.date <= 1 && alignment.size <= 1, 'Metadata headings and values share their column edges');
  await expect(dialog.locator('.folder-picker-date').first(), 'Wide metadata includes hours and minutes').toHaveText(/\d{1,2}:\d{2}/);
  await option('guides').click();
  await expect(option('guides')).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.locator('.folder-picker-target')).toContainText('guides');
  await expect(option('資料')).toHaveCount(0);
  await expect(option('자료')).toBeVisible();
  await expect(open).toContainText('guides');
  // A folder at the same row in the next listing must not receive the second click.
  const nestedPath = [folder, 'guides', 'nested'].join(sep);
  const nextListing = async route => {
    const response = await route.fetch({headers:{...route.request().headers(),Connection:'close'}});
    const value = await response.json();
    if(value.path === [folder,'guides'].join(sep)) value.entries.unshift({name:'nested',kind:'folder',path:nestedPath});
    await route.fulfill({response,json:value});
  };
  await page.route('**/api/folder-browse?*',nextListing);
  await option('guides').dblclick();
  await option('nested').waitFor();
  await expect(dialog.getByRole('navigation',{name:'Folder location'}).getByRole('button',{name:'guides',exact:true})).toHaveAttribute('aria-current','location');
  await page.unroute('**/api/folder-browse?*',nextListing);
  await dialog.getByRole('button', {name:'Back', exact:true}).click();
  await option('guides').waitFor();
  // #1789: a folder holding only documents is not empty in folder mode; a truly empty listing still is.
  const emptyListing = async route => {
    const response = await route.fetch({headers:{...route.request().headers(),Connection:'close'}});
    const value = await response.json();
    if(value.path === [folder,'guides'].join(sep)) value.entries = [];
    await route.fulfill({response,json:value});
  };
  await page.route('**/api/folder-browse?*',emptyListing);
  await dialog.getByRole('button', {name:'Forward', exact:true}).click();
  await page.getByTestId('folder-picker-meta').getByText(/This folder is empty/).waitFor();
  await page.unroute('**/api/folder-browse?*',emptyListing);
  await dialog.getByRole('button', {name:'Up', exact:true}).click();
  await option('guides').waitFor();
  const names = await dialog.getByRole('option').evaluateAll(rows => rows.map(row => row.getAttribute('aria-label')));
  await dialog.getByRole('button', {name:/^Name/}).click();
  await expect(dialog.getByRole('columnheader').first()).toHaveAttribute('aria-sort','descending');
  await expect.poll(() => dialog.getByRole('option').evaluateAll(rows => rows.map(row => row.getAttribute('aria-label')))).toEqual([...names].reverse());
  await dialog.getByRole('button', {name:/^Name/}).click();
  await dialog.getByRole('button', {name:'Cancel', exact:true}).click();
  await dialog.waitFor({state:'detached'});
  result.cancelKeepsDocument = await section.count() === 0 && await current() === 'technical-document.md';
  await openFolderPicker(page);
  await enterFolder(folder);
  await option('guides').click();
  await open.click();
  await dialog.waitFor({state:'detached'});
  await expect(section).toHaveAttribute('data-root', [folder,'guides'].join(sep));
  await section.getByRole('button',{name:'More actions',exact:true}).click();
  await page.getByRole('menuitem',{name:'Close folder',exact:true}).click();
  await expect(section).toHaveCount(0);


  await openFolderPicker(page);
  await field.fill([folder, 'g'].join(sep));
  await option('guides').waitFor();
  await expect(open).toBeDisabled();
  await expect(dialog.locator('.folder-picker-target')).toHaveText('');
  assert(await dialog.getByRole('option').count() === 1, 'Partial path must filter the folders');
  await field.press('Tab');
  await page.getByTestId('folder-picker-meta').getByText(/No subfolders/).waitFor();
  assert(await field.inputValue() === [folder, 'guides', ''].join(sep), 'Tab completes into the folder');
  await field.press('Backspace');
  await editPath();
  await option('guides').waitFor();
  assert(await field.inputValue() === folder + sep, 'Backspace returns to the parent');
  result.completesAndGoesUp = true;

  // A late answer for a previous directory cannot replace the current list.
  let release;
  let markStarted;
  const held = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { markStarted = resolve; });
  const delayedPath = [folder, 'guides'].join(sep);
  const handler = async route => {
    const requested = requestedFolder(route.request().url()).replace(/[\\/]+$/, '');
    if (requested !== delayedPath) return route.continue();
    const response = await route.fetch({ headers: { ...route.request().headers(), Connection: "close" } });
    markStarted();
    await held;
    await route.fulfill({response});
  };
  await page.route('**/api/folder-browse?*', handler);
  try {
    await enterFolder(delayedPath);
    await started;
    await enterFolder(folder);
    await option('guides').waitFor();
    const answered = page.waitForResponse(response => requestedFolder(response.url()) === delayedPath + sep);
    release();
    await answered;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    result.keepsNewerListing = await option('guides').count() === 1 && await field.inputValue() === folder + sep;
  } finally {
    release();
    await page.unroute('**/api/folder-browse?*', handler);
  }

  // Address Enter navigates to the typed location; confirmation opens it, not a completion child.
  await field.press('ArrowDown');
  assert(await field.getAttribute('aria-activedescendant'), 'ArrowDown focuses a completion row');
  await field.press('Enter');
  await open.click();
  await dialog.waitFor({state:'detached'});
  await section.waitFor();
  assert(await bar.getByRole("button", {name:"Collapse Explorer", exact:true}).evaluate(node => node === document.activeElement), 'Successful folder Open returns focus to the Activity bar Explorer item');
  await checkSidebarEntry('one');
  const sectionToggle = target => target.getByRole('button', {name:/^(Collapse|Expand) folder /});
  const firstSection = section.first();
  const toggle = firstSection.locator('.sidebar-folder-toggle');
  assert(await toggle.count() === 1 && await toggle.getAttribute('aria-expanded') === 'true',
    'Opened folder section must expose an expanded toggle button');
  assert(await toggle.getAttribute('aria-controls') === await firstSection.getByRole('tree').getAttribute('id'),
    'Section toggle must control its tree');
  const rootName = firstSection.locator('.sidebar-folder-name .sidebar-tree-name');
  await rootName.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(firstSection.getByRole('tree')).toBeHidden();
  await rootName.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await rootName.dblclick();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await rootName.click({button:'right'});
  await page.locator('[data-slot="context-menu-content"]').waitFor();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await item('More actions').click();
  await page.getByRole('menuitem', {name:'Close folder', exact:true}).waitFor();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await toggle.focus();
  await page.keyboard.press('Enter');
  assert(await toggle.getAttribute('aria-expanded') === 'false' && !await firstSection.getByRole('tree').isVisible(),
    'Enter must collapse the whole section');
  await item('New document…').click();
  const filename = page.getByTestId('new-file-name');
  await expect(filename).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await filename.press('Escape');
  await expect(filename).toHaveCount(0);
  await expect(item('New document…')).toBeFocused();
  await toggle.click();
  result.enterOpensTypedFolder = await section.getByTitle(folder, {exact:true}).count() === 1;
  const refreshed = page.waitForResponse(response => response.url().includes('/api/folder-browse?') &&
    requestedFolder(response.url()) === folder + sep);
  await openFolderPicker(page);
  await refreshed;
  await option('guides').waitFor();
  // The opened folder is a favorite, so it is not repeated as recent. It returns there once closed, below.
  await expect(dialog.getByRole('region', {name:'Favorites'}).getByTitle(folder, {exact:true})).toBeVisible();
  await expect(dialog.getByRole('region', {name:'Recent folders'}).getByTitle(folder, {exact:true})).toHaveCount(0);
  await field.press('Escape');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  result.refreshesOnReopen = await section.getByTitle(folder, {exact:true}).count() === 1;

  // Open adds an unrelated folder as its own section; Reload restores their order;
  // Close folder removes only its own section.
  const guides = [root, 'tmp', 'folder-memory-b'].join(sep);
  const roots = () => section.evaluateAll(sections => sections.map(element => element.dataset.root));
  await openFolderPicker(page);
  await enterFolder(guides);
  await page.getByTestId('folder-picker-meta').getByText(/No subfolders/).waitFor();
  await open.click();
  await dialog.waitFor({state:'detached'});
  await section.nth(1).waitFor();
  assert(await toggle.getAttribute('aria-expanded') === 'false', 'Opening another folder must keep section collapse');
  await checkSidebarEntry('several');
  assert(await toggle.getAttribute('aria-expanded') === 'false', 'Relisting and tool/layout changes must keep section collapse');
  assert(JSON.stringify(await roots()) === JSON.stringify([folder, guides]), 'Open adds a folder after the opened ones');
  await page.reload();
  await ready();
  await section.nth(1).waitFor();
  assert(await toggle.getAttribute('aria-expanded') === 'false' && !await firstSection.getByRole('tree').isVisible(),
    'Reload must restore the remembered section collapse');
  assert(JSON.stringify(await roots()) === JSON.stringify([folder, guides]), 'Reload lists the opened folders again in order');
  if (screenshots) {
    for (const width of [1440, 640]) {
      await resizeViewport({width, height:812});
      if (await bar.getByRole('button', {name:'Expand Explorer', exact:true}).isVisible()) {
        await bar.getByRole('button', {name:'Expand Explorer', exact:true}).click();
      }
      await bar.getByRole('button', {name:'Collapse Explorer', exact:true}).waitFor();
      const environment = await page.evaluate(async () => {
        await document.fonts.ready; document.activeElement?.blur(); document.querySelector('.document-scroll[data-active="true"]').scrollTo(0, 0);
        return {viewport:[innerWidth, innerHeight], dpr:devicePixelRatio, zoom:visualViewport.scale,
          cssZoom:getComputedStyle(document.documentElement).zoom, font:getComputedStyle(document.querySelector('.sidebar > .panel-header h2')).fontFamily,
          scroll:[scrollX, document.querySelector('.document-scroll[data-active="true"]').scrollTop], language:document.documentElement.lang,
            rootNameWidth:document.querySelector('.sidebar-folder-name .sidebar-tree-name')?.getBoundingClientRect().width};
      });
      await page.mouse.move(width - 2, 2);
      await page.screenshot({path:`tmp/picker-capture/sidebar-restored-collapsed-${width}.png`});
      captureMetadata.push({state:'restored-collapsed', ...environment});
    }
    await resizeViewport({width:1280, height:720});
  }
  await section.nth(1).getByRole('button', {name:'More actions', exact:true}).click();
  await page.getByRole('menuitem', {name:'Close folder', exact:true}).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="folder"]').length === 1);
  result.opensSeveralFolders = JSON.stringify(await roots()) === JSON.stringify([folder]);
  assert(await toggle.getAttribute('aria-expanded') === 'false', 'Closing another folder must retain section collapse');

  await folderMenu('Close folder');
  await page.reload();
  await ready();
  assert(await section.count() === 0, 'Reload restores no folder after the last one is closed');
  await openFolderPicker(page);
  const recent = dialog.getByRole('region', {name:'Recent folders'});
  await recent.getByRole('button', {name:folder.split(sep).pop(), exact:true}).click();
  await option('guides').waitFor();
  await editPath();
  result.remembersRecent = await field.inputValue() === folder + sep;
  await field.fill([folder, '자'].join(sep));
  await option('자료').waitFor();
  await field.press('ArrowRight');
  await page.getByTestId('folder-picker-meta').getByText(/No subfolders/).waitFor();
  assert(await field.inputValue() === [folder, '자료', ''].join(sep), 'Right completes a Korean folder path');
  await field.press('Backspace');
  await editPath();
  await option('guides').waitFor();
  result.completesKoreanPath = true;

  // New folder creates inside the listed folder and selects it; nothing opens. Escape leaves
  // the name row before the dialog; rejected names create nothing.
  const newFolder = dialog.getByRole('button', {name:'New folder', exact:true});
  const newFolderName = page.getByTestId('new-folder-name');
  const newFolderError = async text => {
    await expect(newFolderName).toHaveAccessibleDescription(text);
    await expect(page.locator('[data-slot="popover-content"]').getByRole('alert').filter({hasText:text})).toBeVisible();
  };
  await newFolder.click();
  await newFolderName.fill('..');
  await newFolderName.press('Enter');
  await newFolderError('Enter a folder name without a directory path.');
  await newFolderName.fill('CON');
  await newFolderName.press('Enter');
  await newFolderError('folder name is reserved on Windows');
  await newFolderName.fill('guides');
  await newFolderName.press('Enter');
  await newFolderError('a file or folder with that name already exists');
  if (screenshots) await page.screenshot({path:'tmp/picker-capture/07-picker-new-folder.png'});
  await newFolderName.press('Escape');
  await newFolderName.waitFor({state:'detached'});
  assert(await dialog.isVisible() && await newFolder.evaluate(node => node === document.activeElement), 'Escape leaves only the name row');
  await newFolder.click();
  await newFolderName.fill('picked');
  let releaseCreate;
  const heldCreate = new Promise(resolve => { releaseCreate = resolve; });
  const holdCreate = async route => {
    if (route.request().method() !== 'POST' || route.request().postDataJSON()?.name !== 'picked') return route.fallback();
    const response = await route.fetch({ headers: { ...route.request().headers(), Connection: 'close' } });
    await heldCreate;
    await route.fulfill({ response });
  };
  await page.route('**/api/folder', holdCreate);
  let answered;
  try {
    const requested = page.waitForRequest(request => request.url().endsWith('/api/folder') && request.method() === 'POST');
    await newFolderName.press('Enter');
    await requested;
    answered = page.waitForResponse(response => response.url().endsWith('/api/folder') && response.request().method() === 'POST');
    await expect(newFolderName).toBeDisabled();
    await option('guides').click({force:true});
    await expect(option('guides')).toHaveAttribute('aria-selected', 'false');
    await expect(open).toBeDisabled();
    const cancel = dialog.getByRole('button', {name:'Cancel', exact:true});
    await expect(cancel).toBeDisabled();
    await expect(dialog.getByRole('button', {name:'Cancel new folder', exact:true})).toBeDisabled();
    await cancel.click({force:true});
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await expect(newFolderName).toBeDisabled();
  } finally {
    releaseCreate();
    await answered;
    await page.unroute('**/api/folder', holdCreate);
  }
  await expect(option('picked')).toHaveAttribute('aria-selected', 'true');
  await expect(open).toContainText('picked');
  await expect(dialog.getByRole('button', {name:'Cancel', exact:true})).toBeEnabled();
  await expect(dialog.getByRole('listbox')).toBeFocused();
  await expect(option('guides')).toBeVisible();
  result.pickerCreatesFolder = await section.count() === 0 && await option('guides').count() === 1;

  // The dialog remains inside both desktop and narrow viewports; Open/Cancel stay reachable.
  await resizeViewport({width:1440, height:1000});
  if (screenshots) await page.screenshot({path: 'tmp/picker-capture/04-final.png'});
  await resizeViewport({width:640, height:812});
  await editPath();
  await field.fill(folder + sep + 'long-folder-name-'.repeat(12));
  await expect(page.getByTestId('folder-picker-meta')).toHaveText('No matches');
  const bounds = await dialog.boundingBox();
  const buttonBounds = await open.boundingBox();
  assert(bounds.x >= 0 && bounds.x + bounds.width <= 640 && bounds.y >= 0 && bounds.y + bounds.height <= 812, 'Dialog fits the viewport');
  assert(buttonBounds.x >= bounds.x && buttonBounds.x + buttonBounds.width <= bounds.x + bounds.width, 'Long Open label fits the dialog');
  assert(await dialog.getByRole('button', {name:'Cancel', exact:true}).isVisible(), 'Cancel remains reachable');
  if (screenshots) await page.screenshot({path: 'tmp/picker-capture/05-narrow.png'});
  await resizeViewport({width:1280, height:720});
  result.fitsViewport = true;

  await enterFolder([folder, 'missing'].join(sep));
  await page.getByTestId('folder-picker-meta').getByText('folder does not exist', {exact:true}).waitFor();
  await expect(open).toBeDisabled();
  await field.press('Enter');
  await dialog.getByRole('alert').getByText('folder does not exist', {exact:true}).waitFor();
  await editPath();
  result.keepsInvalidPath = await field.inputValue() === [folder, 'missing', ''].join(sep) && await section.count() === 0;

  // A file is not a folder: the dialog says so and nothing is listed.
  await page.getByTestId('folder-path').fill([folder, 'index.md'].join(sep));
  await field.press('Enter');
  await page.getByRole('dialog').getByText('folder path must point to a directory').waitFor();
  result.rejectsFile = await section.count() === 0;

  // The chosen folder lists sub-folders first, then Markdown files, without opening any.
  await editPath();
  await page.getByTestId('folder-path').fill(`"${folder}"`);
  await open.click();
  await page.getByRole('dialog').waitFor({state:'detached'});
  await section.waitFor();
  const hostEntries = (await (await page.request.get(`${origin}/api/folder?root=${encodeURIComponent(folder)}`, { headers: { Connection: "close" } })).json()).entries;
  // The Host orders names in its own locale; the Explorer shows the same entries folders first, then by name in the UI language.
  const hostItems = await page.evaluate(entries => {
    const names = new Intl.Collator(document.documentElement.lang, { numeric: true });
    return [...entries].sort((a, b) => a.kind === b.kind || (a.kind !== 'folder' && b.kind !== 'folder') ? names.compare(a.name, b.name) : a.kind === 'folder' ? -1 : 1)
      .map(entry => entry.name);
  }, hostEntries);
  assert(JSON.stringify(await items()) === JSON.stringify(hostItems), 'The sidebar lists the Host entries in Explorer name order: ' + JSON.stringify(await items()));
  result.listsFolder = await current() === 'technical-document.md';

  await row('index.md').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="current-file"]')?.title.endsWith('index.md'));
  await ready();
  const captureName = async (width, height, theme, state) => {
    await resizeViewport({width, height});
    await page.evaluate(async theme => {
      const { i18n } = await import('/src/i18n.ts');
      const { applyTheme } = await import('/src/theme.ts');
      await i18n.changeLanguage('ko');
      await applyTheme(theme);
      await document.fonts.ready;
    }, theme);
    const expand = bar.getByRole('button', {name:'탐색기 펼치기', exact:true});
    if (await expand.isVisible()) await expand.click();
    await firstSection.getByRole('button', {name:'새 문서…', exact:true}).click();
    await expect(filename).toBeFocused();
    await filename.fill('검토 기록');
    await page.mouse.move(width - 2, 2);
    await page.screenshot({path:`tmp/explorer-inline-2409/${state}-${width}-${theme}.png`});
    await filename.press('Escape');
  };
  if (screenshots) {
    await captureName(1440, 900, 'light', 'new');
    await captureName(1440, 900, 'dark', 'new');
    await captureName(1920, 1080, 'light', 'new');
    await captureName(640, 812, 'dark', 'new');
    await page.evaluate(async () => {
      const { i18n } = await import('/src/i18n.ts');
      const { applyTheme } = await import('/src/theme.ts');
      await i18n.changeLanguage('en'); await applyTheme('light');
    });
  }
  result.opensDocument = await row('index.md').getAttribute('aria-current') === 'page';

  // Keep the previous date order while a save refreshes the names before the dates.
  const chooseSort = async name => {
    await item('More actions').click();
    await page.getByRole('menuitemradio', {name, exact:true}).click();
  };
  let saving = false;
  const sidebarDates = Promise.withResolvers();
  const isSidebarDates = url => url.startsWith(`${origin}/api/folder?`) && queryPath(url) === folder && !url.includes('metadata=0');
  const refreshDates = async route => {
    if (!isSidebarDates(route.request().url())) return route.fallback();
    const response = await route.fetch({headers:{...route.request().headers(), Connection:'close'}});
    const listing = await response.json();
    if (saving) await sidebarDates.promise;
    for (const entry of listing.entries) {
      entry.modifiedAt = entry.name === (saving ? 'index.md' : 'notes.md') ? '2026-01-02' : '2026-01-01';
    }
    await route.fulfill({response,json:listing});
  };
  await page.route('**/api/folder?*', refreshDates);
  try {
    await chooseSort('Date modified');
    const byDate = [...hostItems.slice(0,-2), 'notes.md', 'index.md'];
    await expect.poll(items).toEqual(byDate);
    await page.locator('[data-document-tab][data-active=true] .document-editor > .paragraph').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Saved.');
    saving = true;
    const refreshing = page.waitForRequest(request => isSidebarDates(request.url()));
    await page.keyboard.press('Control+s');
    await refreshing;
    await expect(page.getByTestId('status')).toHaveAttribute('data-operation', 'saved');
    const pendingOrder = await items();
    sidebarDates.resolve();
    await expect.poll(items).toEqual(hostItems);
    expect(pendingOrder).toEqual(byDate);
    await chooseSort('Name');
  } finally {
    sidebarDates.resolve();
    await page.unroute('**/api/folder?*', refreshDates);
  }
  // Restore the ready tab used by the remaining navigation checks.
  await page.getByRole('button', {name:'File actions', exact:true}).click();
  await page.getByRole('menuitem', {name:'Reload', exact:true}).click();
  await ready();

  await resizeViewport({width:1280,height:720});
  await resizeViewport({width:640,height:900});
  await expect(explorerToggle).toHaveAttribute('aria-expanded','false');
  await explorerToggle.click();
  await row('index.md').click();
  await expect(explorerToggle).toHaveAttribute('aria-expanded','false');
  await expect(explorerToggle).toBeFocused();
  await resizeViewport({width:1280,height:720});
  await expect(explorerToggle).toHaveAttribute('aria-expanded','true');

  // A folder expands in place and only it is listed; its entries sit one level deeper.
  const guidesPath = [folder, 'guides'].join(sep);
  folderRequests.length = 0;
  await row('guides').click();
  await row('install.md').waitFor();
  // The Host's name order depends on the platform; guides' own entry follows it.
  const expandedTree = hostItems.flatMap(name => (name === 'guides' ? [name, 'install.md'] : [name]));
  assert(JSON.stringify(await items()) === JSON.stringify(expandedTree), 'Expanded tree: ' + JSON.stringify(await items()));
  assert(JSON.stringify(folderRequests) === JSON.stringify([guidesPath]), 'Expanding lists only that folder: ' + JSON.stringify(folderRequests));
  result.expandsInPlace = await row('guides').getAttribute('aria-expanded') === 'true' && await row('install.md').getAttribute('aria-level') === '2' &&
    await row(/^Up to/).count() === 0;
  await row('install.md').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="current-file"]')?.title.endsWith('install.md'));
  await ready();

  // Tool switches retain the tree's expansion, scroll and last keyboard stop without listing again.
  const viewport = page.viewportSize();
  // Without the former Explorer footer, a shorter window still leaves the tree less room than its rows.
  await resizeViewport({width:1280, height:220});
  await row('install.md').focus();
  await page.keyboard.press('End');
  const tree = section.getByRole('tree');
  const treeState = () => tree.evaluate(node => ({scroll:node.scrollTop, stop:node.querySelector('[tabindex="0"]')?.textContent}));
  const retained = await treeState();
  assert(retained.scroll > 0, 'Short window must exercise a scrolled tree');
  const requestsBeforeSwitch = folderRequests.length;
  await toggle.focus();
  await page.keyboard.press('Space');
  assert(await toggle.getAttribute('aria-expanded') === 'false' && !await tree.isVisible() && await current() === 'install.md',
    'Space must hide even the current document without changing it');
  await page.keyboard.press('Tab');
  assert(await item('New document…').evaluate(node => node === document.activeElement), 'Tab follows the visual order from disclosure to creation');
  await page.keyboard.press('Shift+Tab');
  assert(await toggle.evaluate(node => node === document.activeElement), 'Reverse Tab returns to the section toggle');
  await page.keyboard.press('Space');
  assert(await row('guides').getAttribute('aria-expanded') === 'true' && await row('install.md').getAttribute('aria-current') === 'page' &&
    JSON.stringify(await treeState()) === JSON.stringify(retained) && folderRequests.length === requestsBeforeSwitch,
    'Expanding section must retain child expansion, current marker, scroll and keyboard stop without relisting');
  for (const action of ['New document…', 'More actions']) {
    await page.keyboard.press('Tab');
    assert(await item(action).evaluate(node => node === document.activeElement), `Tab reaches ${action} in visual order`);
  }
  await page.keyboard.press('Tab');
  assert(await tree.locator('[tabindex="0"]').evaluate(node => node === document.activeElement), 'Tab enters the retained tree stop');
  await page.getByRole('button', {name:'Document settings', exact:true}).click();
  assert(await section.locator('[role="tree"]').isVisible(), 'Document settings must retain the mounted file navigation while expanded');
  await page.keyboard.press('Escape');
  await page.getByRole('region', {name:'Document settings',exact:true}).locator('.display-settings').waitFor({state:'hidden'});
  assert(JSON.stringify(await treeState()) === JSON.stringify(retained), 'Settings reset tree scroll or keyboard stop');
  await page.getByRole('button', {name:'Collapse Explorer', exact:true}).click();
  await page.getByRole('button', {name:'Expand Explorer', exact:true}).click();
  assert(JSON.stringify(await treeState()) === JSON.stringify(retained) && await row('guides').getAttribute('aria-expanded') === 'true' &&
    folderRequests.length === requestsBeforeSwitch, 'Reopening Explorer reset the tree or reloaded its folder');
  await resizeViewport(viewport);
  result.settingsPreservesTree = true;

  // #494: manual refresh updates cached children without scanning unknown folders or touching tabs.
  const tabsBeforeRefresh = await page.getByRole('tab').allTextContents();
  const editorBeforeRefresh = await page.locator('[data-document-tab][data-active=true] .document-editor').evaluate(n => ({doc:n.editor.getJSON(), selection:n.editor.state.selection.toJSON()}));
  const preferencesBeforeRefresh = await page.evaluate(() => [localStorage.getItem("litzio.openFolders.v2"), localStorage.getItem("litzio.collapsedFolderSections.v2")]);
  const refreshRoute = async route => {
    const response = await route.fetch({ headers: { ...route.request().headers(), Connection: "close" } });
    const listing = await response.json();
    if (listing.path === folder || listing.path === guidesPath) {
      listing.entries = listing.entries.filter(entry => entry.name !== 'index.md');
      listing.entries.push({name:'refresh-added.md', path:listing.path + sep + 'refresh-added.md', kind:'document', native:true});
    }
    await route.fulfill({response, json:listing});
  };
  await page.route('**/api/folder?*', refreshRoute);
  folderRequests.length = 0;
  await folderMenu('Refresh');
  await expect.poll(async () => ({
    added: await row('refresh-added.md').count(),
    previous: await row('index.md').count(),
  }), { message: 'Refresh must update root and loaded child additions/removals' }).toEqual({ added: 2, previous: 0 });
  assert(JSON.stringify([...folderRequests].sort()) === JSON.stringify([folder, guidesPath].sort()), 'Refresh reads only loaded reachable folders');
  assert(await row('guides').getAttribute('aria-expanded') === 'true' && await row('install.md').getAttribute('aria-current') === 'page', 'Refresh retains expansion and active selection');
  assert(JSON.stringify(await page.getByRole('tab').allTextContents()) === JSON.stringify(tabsBeforeRefresh) && await current() === 'install.md', 'Refresh retains tabs including removed files');
  assert(JSON.stringify(await page.locator('[data-document-tab][data-active=true] .document-editor').evaluate(n => ({doc:n.editor.getJSON(), selection:n.editor.state.selection.toJSON()}))) === JSON.stringify(editorBeforeRefresh), 'Refresh preserves editor content and selection');
  await page.unroute('**/api/folder?*', refreshRoute);
  // The center uses the same root handler even with the entire section hidden.
  await toggle.click();
  folderRequests.length = 0;
  await page.keyboard.press('Control+Slash');
  const refreshCenter = page.getByRole('dialog', {name:'Command center', exact:true});
  await refreshCenter.getByRole('combobox').fill('> refresh folder');
  await page.keyboard.press('Enter');
  await refreshCenter.waitFor({state:'detached'});
  await page.waitForFunction(() => ![...document.querySelectorAll('.sidebar-tree-name')].some(n => n.textContent === 'refresh-added.md'));
  assert(await toggle.getAttribute('aria-expanded') === 'false', 'Center refresh retains collapsed section');
  assert(JSON.stringify([...folderRequests].sort()) === JSON.stringify([folder, guidesPath].sort()), 'Center refresh reuses the loaded-list handler');
  await toggle.click();
  assert(JSON.stringify(await items()) === JSON.stringify(expandedTree), 'Refresh restores actual Host listing');
  assert(JSON.stringify(await page.evaluate(() => [localStorage.getItem("litzio.openFolders.v2"), localStorage.getItem("litzio.collapsedFolderSections.v2")])) === JSON.stringify(preferencesBeforeRefresh), 'Refresh itself must not write preferences');
  result.refreshLoadedFolders = true;

  // #927: a real external write must appear without a manual refresh or focus event.
  await row('install.md').focus();
  const refreshObservations = [];
  const writeStarted = Date.now();
  const observeRefresh = async response => {
    const url = response.url();
    const version = url.startsWith(`${origin}/api/folder-version?`);
    if ((!version && !url.startsWith(`${origin}/api/folder?`)) || !decodeURIComponent(url).includes(folder)) return;
    try {
      const value = await response.json();
      refreshObservations.push({ms:Date.now() - writeStarted, kind:version ? 'version' : 'listing', status:response.status(),
        ...(version ? {version:value.version} : {entries:value.entries?.map(entry => entry.name)})});
    } catch { /* A failed response is already covered by the console diagnostics. */ }
  };
  page.on('response', observeRefresh);
  try {
    await folderFixture.change('add');
    await row('external.txt').waitFor({timeout:8000});
  } catch (cause) {
    throw new Error(`External write did not appear. Host observations: ${JSON.stringify(refreshObservations)}`, {cause});
  } finally { page.off('response', observeRefresh); }
  assert(await row('guides').getAttribute('aria-expanded') === 'true' &&
    await row('install.md').getAttribute('aria-current') === 'page' && await focusedRow() === 'install.md',
    'External changes preserve expansion, selection and keyboard focus');
  await row('external-folder').waitFor();
  await folderFixture.change('rename');
  await row('renamed.txt').waitFor(); await row('renamed-folder').waitFor();
  assert(await row('external.txt').count() === 0 && await row('external-folder').count() === 0, 'Renamed entries replace their previous names');
  await folderFixture.change('remove');
  await row('renamed.txt').waitFor({state:'detached', timeout:8000});
  await row('renamed-folder').waitFor({state:'detached'});
  // Keep a rename draft and focus intact during an automatic listing update.
  await row('install.md').click({button:'right'});
  await page.getByRole('menuitem', {name:'Rename…', exact:true}).click();
  const renameInput = sidebar.getByRole('textbox', {name:'File name', exact:true});
  await renameInput.fill('unfinished rename');
  // Freeze the notification version: only the periodic fallback can find this write.
  const frozenVersion = async route => route.fulfill({json:{version:'frozen-test-version'}});
  await page.route('**/api/folder-version?*', frozenVersion);
  await page.waitForResponse(r => r.url().includes('/api/folder-version?'));
  await folderFixture.change('add');
  folderRequests.length = 0;
  await page.clock.fastForward(60_000);
  await row('external.txt').waitFor();
  assert(await renameInput.inputValue() === 'unfinished rename' && await renameInput.evaluate(n => n === document.activeElement),
    'Periodic refresh retains the rename draft and its keyboard focus');
  assert(folderRequests.every(path => path === folder || path === guidesPath), 'Automatic refresh reads only loaded listings');
  await renameInput.press('Escape');
  await expect(row('install.md')).toBeFocused();
  // Keep three listings cached and measure the requests in flight across a focus refresh.
  const listed = page.waitForResponse(r => r.url().startsWith(origin + '/api/folder?') && queryPath(r.url())?.endsWith('external-folder'));
  await row('external-folder').click();
  await listed;
  await row('external-folder').click();
  await page.evaluate(async () => {
    const original = window.fetch;
    const paths = new Set();
    const gate = Promise.withResolvers();
    const refresh = window.folderRefresh = {
      active: 0, peak: 0, reads: 0, checks: 0,
      release: gate.resolve, restore: () => { window.fetch = original; delete window.folderRefresh; },
    };
    window.fetch = async (url, init) => {
      const target = new URL(url, location.href);
      if (target.pathname === '/api/folder-version' && target.searchParams.has('root')) {
        refresh.checks++;
        return Response.json({ version: refresh.version ?? 'frozen-test-version' });
      }
      if (target.pathname !== '/api/folder' || !target.searchParams.has('background')) return original(url, init);
      refresh.peak = Math.max(refresh.peak, ++refresh.active);
      refresh.reads++;
      try {
        const response = await original(url, init);
        paths.add(target.searchParams.get('path'));
        if (paths.size === 3) await gate.promise;
        return response;
      } finally { refresh.active--; }
    };
    window.dispatchEvent(new Event('focus'));
    while (paths.size < 3 || refresh.active !== 1) await new Promise(requestAnimationFrame);
  });
  try {
    // Hold the last listing across two polls. A single change must cause just one more pass.
    const first = await page.evaluate(() => {
      window.folderRefresh.version = 'last-change';
      return window.folderRefresh.reads;
    });
    const poll = async () => {
      const before = await page.evaluate(() => window.folderRefresh.checks);
      await page.clock.fastForward(2_000);
      await page.waitForFunction(n => window.folderRefresh.checks > n, before);
    };
    await poll();
    await poll();
    await page.evaluate(() => window.folderRefresh.release());
    await page.waitForFunction(() => !window.folderRefresh.active);
    await poll();
    await page.waitForFunction(n => window.folderRefresh.reads >= n * 2 && !window.folderRefresh.active, first);
    await poll();
    const { peak, reads } = await page.evaluate(() => window.folderRefresh);
    assert(peak <= 2, 'Automatic listing concurrency: ' + peak);
    assert(reads === first * 2, 'One change must stop after one more pass: ' + reads + ' requests for ' + first + ' listings');
  } finally {
    await page.evaluate(() => { window.folderRefresh.release(); window.folderRefresh.restore(); });
  }
  await row('install.md').focus();
  await folderFixture.change('remove');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await row('external.txt').waitFor({state:'detached'});
  await page.unroute('**/api/folder-version?*', frozenVersion);
  result.autoRefresh = true;

  // Keyboard: Left goes to the parent and then collapses; Right expands and then enters;
  // Home, End and the arrows move through visible items; Enter toggles a folder.
  await row('install.md').focus();
  await page.keyboard.press('ArrowLeft');
  assert(await focusedRow() === 'guides', 'Left moves to the parent folder');
  await page.keyboard.press('ArrowLeft');
  await row('install.md').waitFor({state:'detached'});
  await page.keyboard.press('ArrowRight');
  await row('install.md').waitFor();
  await page.keyboard.press('ArrowRight');
  assert(await focusedRow() === 'install.md', 'Right on an expanded folder moves to its first entry');
  await page.keyboard.press('End');
  assert(await focusedRow() === expandedTree.at(-1), 'End moves to the last visible item');
  await page.keyboard.press('Home');
  assert(await focusedRow() === expandedTree[0], 'Home moves to the first visible item');
  await page.keyboard.press('ArrowDown');
  assert(await focusedRow() === expandedTree[1], 'Down moves to the next visible item');
  await row('guides').focus();
  await page.keyboard.press('Enter');
  await row('install.md').waitFor({state:'detached'});
  result.treeKeyboard = await current() === 'install.md' && await focusedRow() === 'guides';

  // A listing that answers after its folder was collapsed again neither reopens it nor moves focus.
  let releaseListing;
  let markListing;
  const heldListing = new Promise(resolve => { releaseListing = resolve; });
  const listingStarted = new Promise(resolve => { markListing = resolve; });
  const heldPath = [folder, '자료'].join(sep);
  const holdListing = async route => {
    if (queryPath(route.request().url()) !== heldPath) return route.continue();
    const response = await route.fetch({ headers: { ...route.request().headers(), Connection: "close" } });
    markListing();
    await heldListing;
    await route.fulfill({response});
  };
  await page.route('**/api/folder?*', holdListing);
  try {
    await row('자료').click();
    await listingStarted;
    await row('자료').click();
    await row('guides').click();
    await row('install.md').waitFor();
    const answered = page.waitForResponse(response => response.url().startsWith(`${origin}/api/folder?`) &&
      queryPath(response.url()) === heldPath);
    releaseListing();
    await answered;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    result.lateListingKeepsTree = await row('자료').getAttribute('aria-expanded') === 'false' && await row('메모.md').count() === 0 &&
      await focusedRow() === 'guides';
  } finally {
    releaseListing();
    await page.unroute('**/api/folder?*', holdListing);
  }

  // Unsaved work stays in its tab while another tree document opens.
  await page.locator('[data-document-tab][data-active=true] .document-editor > .paragraph').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Draft.');
  await row('notes.md').click();
  await waitForActivePath(page, [folder, 'notes.md'].join(sep)); await ready();
  await page.getByRole('tab', {name:'install.md, Unsaved changes',exact:true}).click();
  result.keepsUnsavedWork = await current() === 'install.md' &&
    (await page.locator('[data-document-tab][data-active=true] .document-editor > .paragraph').first().innerText()).endsWith('Draft.');
  await item('New document…').click();
  await filename.fill('blocked');
  assert(createRequests === 0 && await current() === 'install.md', 'Folder New preserves unsaved work without creating a file');
  await filename.press('Escape');
  result.folderNewKeepsUnsavedWork = true;
  await page.getByRole('button', {name:'File actions', exact:true}).click();
  await page.getByRole('menuitem', {name:'Reload', exact:true}).click();
  await page.getByRole('button', {name:'Discard and reload', exact:true}).click();
  await page.getByRole('dialog').waitFor({state:'detached'});
  await ready();

  // Root creation stays available at a narrow viewport.
  await row('index.md').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="current-file"]')?.title.endsWith('index.md'));
  await ready();
  await resizeViewport({width:640, height:812});
  if(await explorerToggle.getAttribute('aria-expanded') === 'false') await explorerToggle.click();
  await toggle.click();
  await item('New document…').click();
  await expect(filename).toBeFocused();
  await filename.fill('cancelled');
  await filename.press('Escape');
  await expect(filename).toHaveCount(0);
  await item('New document…').click();
  assert(await filename.inputValue() === '', 'Reopening clears the cancelled name');
  await filename.fill('cancelled-again');
  await page.locator('.app-brand').click();
  await expect(filename).toHaveCount(0);
  await expect(item('New document…')).toBeFocused();
  await expect(explorerToggle).toHaveAttribute('aria-expanded','true');
  assert(createRequests === 0 && await current() === 'index.md', 'Cancel and Escape do not create or switch documents');
  result.folderNewCancels = true;

  await item('New document…').click();
  for (const invalid of ['.', '..', '../outside.md', 'guides/nested.md', 'guides\\nested.md']) {
    await filename.fill(invalid);
    await filename.press('Enter');
    await expect(filename).toHaveAccessibleDescription('Enter a file name without a directory path.');
  }
  assert(createRequests === 0, 'Rejected names never reach file creation');
  result.folderNewRejectsPaths = true;
  await filename.fill('');
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.imeSetComposition', {text:'한', selectionStart:1, selectionEnd:1});
    await filename.dispatchEvent('keydown', {key:'Enter', code:'Enter', isComposing:true});
    await expect(filename).toHaveValue('한');
    assert(createRequests === 0, 'Enter during IME composition must not create a document');
    await cdp.send('Input.insertText', {text:'한글'});
    await expect(filename).toHaveValue('한글');
  } finally { await cdp.detach(); }
  await filename.fill('added');
  const newBounds = await filename.boundingBox();
  assert(newBounds.x >= 0 && newBounds.x + newBounds.width <= 640 && newBounds.y >= 0 && newBounds.y + newBounds.height <= 812, 'Name field fits the narrow viewport');
  await filename.press('Enter');
  await expect(filename).toHaveCount(0);
  if (await explorerToggle.getAttribute('aria-expanded') === 'false') await explorerToggle.click();
  // Creating a document keeps its folder and newly listed file visible.
  await row('added.md').waitFor();
  assert(createRequests === 1, 'Only the committed name reached the Host');
  result.listsCreated = await row('added.md').getAttribute('aria-current') === 'page';
  assert(await page.getByTestId('current-file').getAttribute('title') === [folder, 'added.md'].join(sep), 'Omitted extension creates a Markdown file in the chosen folder');
  await resizeViewport({width:1280, height:720});

  // A child context action must use that child even while a root document is active.
  const context = page.locator('[data-slot="context-menu-content"]');
  if (screenshots) for (const width of [1440, 640]) {
    await resizeViewport({width, height:812});
    await page.evaluate(async width => {
      const { i18n } = await import('/src/i18n.ts');
      const { applyTheme } = await import('/src/theme.ts');
      await i18n.changeLanguage(width === 640 ? 'ko' : 'en');
      await applyTheme(width === 640 ? 'dark' : 'light');
      await document.fonts.ready;
    }, width);
    if (await explorerToggle.getAttribute('aria-expanded') === 'false') await explorerToggle.click();
    await row('guides').click({button:'right'});
    await context.waitFor();
    await page.screenshot({path:`tmp/picker-capture/context-child-${width}.png`});
    await page.keyboard.press('Escape');
  }
  if (screenshots) await page.evaluate(async () => {
    const { i18n } = await import('/src/i18n.ts');
    const { applyTheme } = await import('/src/theme.ts');
    await i18n.changeLanguage('en'); await applyTheme('light');
  });
  await resizeViewport({width:1280, height:720});
  await row('guides').click({button:'right'});
  await context.waitFor();
  await context.getByRole('menuitem', {name:'New document…', exact:true}).click();
  await expect(filename).toBeFocused();
  await expect(row('guides')).toHaveAttribute('aria-expanded', 'true');
  await filename.fill('context-child');
  await filename.press('Enter');
  await waitForActivePath(page, [guidesPath, 'context-child.md'].join(sep));
  await row('context-child.md').waitFor();
  await row('added.md').click();
  await waitForActivePath(page, [folder, 'added.md'].join(sep));
  result.childContextCreation = true;

  const existingPath = [folder, 'index.md'].join(sep);
  const read = async path => (await page.request.get(`${origin}/api/document?path=${encodeURIComponent(path)}`, { headers: { Connection: "close" } })).json();
  const beforeExisting = await read(existingPath);
  if (screenshots) {
    await resizeViewport({width:1440, height:900});
    await page.evaluate(async () => {
      const { i18n } = await import('/src/i18n.ts');
      await i18n.changeLanguage('ko');
      await document.fonts.ready;
    });
  }
  await item(screenshots ? '새 문서…' : 'New document…').click();
  await filename.fill('index.md');
  const nextRow = filename.locator('xpath=ancestor::li/following-sibling::li[1]');
  await expectSteadyLayout(filename.or(nextRow), () => filename.press('Enter'));
  const collision = screenshots ? '이름이 같은 파일이 이미 있습니다.' : 'file already exists';
  await expect(filename).toHaveAccessibleDescription(collision);
  await expect(filename).toBeFocused();
  const errorLine = page.getByRole('alert').filter({hasText:collision});
  await expect(errorLine).toBeVisible();
  const inputBounds = await filename.boundingBox(), errorBounds = await errorLine.boundingBox();
  assert(errorBounds.y + errorBounds.height <= inputBounds.y || errorBounds.y >= inputBounds.y + inputBounds.height,
    'The floating error must leave the current input visible');
  assert((await read(existingPath)).revision === beforeExisting.revision && await current() === 'added.md', 'Existing file and current document survive a rejected creation');
  await expect(filename).toHaveValue('index.md');
  if (screenshots) {
    await page.mouse.move(1438, 2);
    await page.screenshot({path:'tmp/explorer-inline-2409/error-1440-light.png'});
  }
  await filename.press('Escape');
  if (screenshots) await page.evaluate(async () => (await import('/src/i18n.ts')).i18n.changeLanguage('en'));
  result.folderNewKeepsExistingFile = true;

  // An explicitly chosen collapsed folder is expanded before inline creation.
  await row('guides').click();
  assert(await row('자료').getAttribute('aria-expanded') === 'false', 'The Korean sub-folder is collapsed');
  const subFolder = [folder, '자료'].join(sep);
  await row('자료').click({button:'right'});
  await context.getByRole('menuitem', {name:'New document…', exact:true}).click();
  await expect(row('자료')).toHaveAttribute('aria-expanded', 'true');
  await filename.fill('추가.md');
  await filename.press('Enter');
  await expect(filename).toHaveCount(0);
  await row('추가.md').waitFor();
  const createdPath = [subFolder, '추가.md'].join(sep);
  assert(await page.getByTestId('current-file').getAttribute('title') === createdPath, 'The supplied .md extension is preserved');
  const editor = page.locator('[data-document-tab][data-active=true] [data-testid="document-editor"] [contenteditable="true"]');
  // The empty paragraph, not the Add a title place above it (#255).
  await editor.locator('> p').first().click();
  await page.keyboard.type('Created in the displayed folder.');
  await page.getByRole('button', {name:'Save', exact:true}).click();
  await page.getByText('Saved', {exact:true}).filter({visible:true}).waitFor();
  await page.getByRole('button', {name:'File actions', exact:true}).click();
  await page.getByRole('menuitem', {name:'Reload', exact:true}).click();
  await ready();
  assert(await current() === '추가.md' && (await editor.innerText()).includes('Created in the displayed folder.') &&
    (await read(createdPath)).source.includes('Created in the displayed folder.'), 'Save and Reload preserve the actual new file');
  result.createsInSubFolderAndPersists = true;

  // New folder shows the created row and focuses it while the open document stays.
  if (await row('guides').getAttribute('aria-expanded') === 'true') await row('guides').click();
  await toggle.click();
  await item('New document…').click();
  await filename.fill('replaced draft');
  await folderMenu('New folder…');
  await expect(filename).toHaveCount(0);
  await expect(newFolderName).toBeFocused();
  await newFolderName.press('Tab');
  await expect(item('More actions')).toBeFocused();
  await row('guides').click({button:'right'});
  await context.getByRole('menuitem', {name:'New folder…', exact:true}).click();
  await newFolderName.fill('chapter');
  await newFolderName.press('Enter');
  await row('chapter').waitFor();
  assert(await row('guides').getAttribute('aria-expanded') === 'true' && await row('chapter').getAttribute('aria-level') === '2' &&
    await current() === '추가.md', 'Sidebar New folder shows the created folder');
  await expect(row('chapter')).toBeFocused();
  const chapterPath = [guidesPath, 'chapter'].join(sep);
  await row('guides').click({button:'right'});
  await context.getByRole('menuitem', {name:'New folder…', exact:true}).click();
  await newFolderName.fill('chapter');
  await newFolderName.press('Enter');
  await expect(newFolderName).toHaveAccessibleDescription('a file or folder with that name already exists');
  await expect(newFolderName).toHaveValue('chapter');
  await expect(newFolderName).toBeFocused();
  await newFolderName.press('Escape');
  await expect(row('guides')).toBeFocused();
  result.sidebarCreatesFolder = true;

  // A folder created while choosing appears in the sidebar folder already listed; the second
  // Escape closes the picker without opening anything.
  await openFolderPicker(page);
  await option('guides').waitFor();
  await newFolder.click();
  await newFolderName.fill('later');
  await newFolderName.press('Enter');
  await expect(option('later')).toHaveAttribute('aria-selected','true');
  await field.press('Escape');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  await row('later').waitFor();
  result.pickerFolderListedInSidebar = await row('later').getAttribute('aria-level') === '1' && await current() === '추가.md' &&
    await section.getByTitle(folder, {exact:true}).count() === 1;

  // The general picker returns focus to its surviving folder-menu trigger, including Cancel.
  await openFolderPicker(page);
  await field.waitFor();
  await dialog.getByRole('button', {name:'Cancel', exact:true}).click();
  await dialog.waitFor({state:'detached'});
  result.opensFolderFromMenu = await current() === '추가.md' && await section.getByRole("button", {name:"More actions", exact:true}).evaluate(node => node === document.activeElement);
  const more = section.getByRole('button', {name:'More actions', exact:true});
  await more.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', {name:'Close folder', exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('menuitem', {name:'Close folder', exact:true}).waitFor({state:'hidden'});
  result.menuKeyboard = await more.evaluate(node => node === document.activeElement) && await section.count() === 1;

  await toggle.click();
  await openFolderPicker(page);
  await field.fill(folder);
  await open.click();
  await dialog.waitFor({state:'detached'});
  assert(await toggle.getAttribute('aria-expanded') === 'false', 'Relisting the active document root must respect manual section collapse');
  await folderMenu('Close folder');
  result.closes = await section.count() === 0 && await current() === '추가.md';

  // Choosing the folder again opens it down to the open document; nothing else is expanded.
  await openFolderPicker(page);
  await field.fill(folder);
  await open.click();
  await dialog.waitFor({state:'detached'});
  await row('추가.md').waitFor();
  result.revealsOpenDocument = await row('자료').getAttribute('aria-expanded') === 'true' &&
    await row('추가.md').getAttribute('aria-current') === 'page' && await row('guides').getAttribute('aria-expanded') === 'false';
  await folderMenu('Close folder');

  // #702: a wider root absorbs multiple sections and preserves expanded children and dirty tabs.
  const openChosen = async path => {
    await openFolderPicker(page);
    await field.fill(path);
    await open.click();
    await dialog.waitFor({state:'detached'});
  };
  await openChosen(guidesPath);
  await row('chapter').click();
  await row('install.md').click();
  await waitForActivePath(page, [guidesPath, 'install.md'].join(sep)); await ready();
  const body = page.locator('[data-document-tab][data-active=true] .document-editor > .paragraph').first();
  await body.click(); await page.keyboard.press('End'); await page.keyboard.type(' Absorption draft.');
  const tabsBefore = await page.getByRole('tablist', {name:'Documents'}).innerText();
  const textBefore = await body.innerText();
  await openChosen(subFolder);
  assert(await section.count() === 2, 'Sibling roots remain separate');
  await openChosen(folder);
  await row('chapter').waitFor();
  assert(JSON.stringify(await roots()) === JSON.stringify([folder]) &&
    await row('guides').getAttribute('aria-expanded') === 'true' &&
    await row('chapter').getAttribute('aria-expanded') === 'true', 'Parent absorbs both roots and carries expansion');
  assert(await body.innerText() === textBefore && await page.getByRole('tablist', {name:'Documents'}).innerText() === tabsBefore &&
    await current() === 'install.md', 'Absorption preserves tabs, active document and unsaved content');
  await resizeViewport({width:1440, height:900});
  if (screenshots) await page.screenshot({path:'tmp/picker-capture/non-overlapping-parent-1440.png'});
  await toggle.click();
  await bar.getByRole('button', {name:'Collapse Explorer', exact:true}).click();
  await page.getByRole('button', {name:'Find documents and commands', exact:true}).click();
  await page.getByRole('dialog', {name:'Command center', exact:true}).getByRole('combobox').fill('>Open folder');
  await page.getByRole('option', {name:'Open folder…', exact:true}).click();
  await editPath();
  await field.fill(chapterPath);
  await open.click();
  await dialog.waitFor({state:'detached'});
  const chapter = row('chapter');
  await chapter.waitFor({state:'visible'});
  await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'treeitem' &&
    document.activeElement?.textContent === 'chapter');
  assert(await section.count() === 1 && await toggle.getAttribute('aria-expanded') === 'true' &&
    await chapter.getAttribute('aria-expanded') === 'true',
    'Opening a deep child reveals and expands it inside the existing root');
  // Open was clicked with the mouse; the focused row must still show its keyboard ring (#2802).
  await expect(chapter).toBeFocused();
  const ring = await chapter.evaluate(node => {
    const probe = document.createElement('i'); probe.style.boxShadow = 'var(--focus-ring-inset)'; node.append(probe);
    const value = getComputedStyle(probe).boxShadow; probe.remove(); return value;
  });
  assert(ring !== 'none', 'The focus ring token resolves');
  await expect(chapter).toHaveCSS('box-shadow', ring);
  assert(await chapter.evaluate(node => {
    const r=node.getBoundingClientRect(), panel=node.closest('.sidebar-content').getBoundingClientRect();
    return r.top >= panel.top && r.bottom <= panel.bottom;
  }), 'The requested child is scrolled into view');
  assert(await page.getByTestId('notice').innerText() === 'Already inside the opened folder folder-navigation.', 'Contained folder Open gives a localized notice');
  assert(await body.innerText() === textBefore && await current() === 'install.md', 'Child navigation preserves the dirty document');
  if (screenshots) await page.screenshot({path:'tmp/picker-capture/non-overlapping-child-1440.png'});
  await body.click();
  await expect(chapter).toHaveCSS('box-shadow', 'none');
  await page.keyboard.press('Control+z');
  assert(!(await body.innerText()).includes('Absorption draft.'), 'Editor Undo remains available after root changes');
  await folderMenu('Close folder');
  await resizeViewport({width:1280, height:720});
  result.nonOverlappingRoots = true;

  // Root identity uses the same compact row as child folders; long names ellipsize with the full path available.
  for (const name of ['a', '한글 English 프로젝트 문서와 설계 자료를 모아둔 아주 긴 폴더 이름 Long Folder Name 2026', 'UnbrokenFolderName'.repeat(7)]) {
    await openFolderPicker(page);
    await enterFolder(folder);
    await option('guides').waitFor();
    await newFolder.click();
    await newFolderName.fill(name);
    await newFolderName.press('Enter');
    await expect(option(name)).toHaveAttribute('aria-selected','true');
    await open.click();
    await dialog.waitFor({state:'detached'});
    await section.getByTitle([folder, name].join(sep), {exact:true}).waitFor();
    for (const width of [1440, 1024, 640]) {
      await resizeViewport({width, height:812});
      if(await explorerToggle.getAttribute('aria-expanded') === 'false') await explorerToggle.click();
      await page.mouse.move(width - 2, 2);
      const geometry = await section.evaluate(async (element, name) => {
        await document.fonts.ready;
        const required = selector => {
          const node = element.querySelector(selector);
          if (!node) throw Error(`Missing folder header element: ${selector}`);
          return node;
        };
        const header = required('.sidebar-folder-header');
        const heading = required('.sidebar-folder-name');
        const label = heading.querySelector('.sidebar-tree-name');
        const bounds = header.getBoundingClientRect();
        const icon = heading.querySelector('.sidebar-tree-chevron svg').getBoundingClientRect();
        const actions = required('.sidebar-folder-actions').getBoundingClientRect();
        const labelBounds = label.getBoundingClientRect();
        const toggle = required('.sidebar-folder-toggle');
        const buttons = [...required('.sidebar-folder-actions').querySelectorAll('button'), toggle];
        const rootStyle = getComputedStyle(document.documentElement);
        return {
          text: label.textContent,
          fullPath: heading.title,
          ellipsis: getComputedStyle(label).textOverflow === 'ellipsis' && getComputedStyle(label).whiteSpace === 'nowrap',
          truncated: label.scrollWidth > label.clientWidth,
          clipped: labelBounds.width <= 0 || labelBounds.left < icon.right || labelBounds.right > actions.left,
          overflow: header.scrollWidth > header.clientWidth || document.documentElement.scrollWidth > innerWidth,
          actionsAtTop: Math.abs(actions.top - bounds.top) < 0.5,
          sameFirstRow: Math.abs(toggle.getBoundingClientRect().top - actions.top) < 0.5,
          iconAtFirstLine: Math.abs(icon.top + icon.height / 2 - labelBounds.top - labelBounds.height / 2) < 0.5,
          reachable: buttons.every(button => {
            const rect = button.getBoundingClientRect();
            return rect.left >= bounds.left && rect.right <= bounds.right + 0.5 &&
              button.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
          }),
          toggleTarget: toggle.getBoundingClientRect().width === parseFloat(rootStyle.getPropertyValue('--size-control-compact')) * parseFloat(rootStyle.fontSize) &&
            toggle.getBoundingClientRect().height === parseFloat(rootStyle.getPropertyValue('--size-control-compact')) * parseFloat(rootStyle.fontSize),
          toggleNeutral: getComputedStyle(toggle).backgroundColor === 'rgba(0, 0, 0, 0)',
          compact: Math.abs(bounds.height - actions.height) < 0.5 && Math.abs(icon.top + icon.height / 2 - actions.top - actions.height / 2) < 0.5,
          labelGap: labelBounds.left - required('.sidebar-tree-icon').getBoundingClientRect().right,
          expectedGap: parseFloat(rootStyle.getPropertyValue('--space-2')) * parseFloat(rootStyle.fontSize),
        };
      }, name);
      assert(geometry.text === name && geometry.fullPath === [folder, name].join(sep) && geometry.ellipsis && !geometry.clipped && !geometry.overflow && geometry.actionsAtTop && geometry.sameFirstRow && geometry.iconAtFirstLine && geometry.reachable && geometry.toggleTarget && geometry.toggleNeutral,
        `Root folder name must remain accessible with reachable actions at ${width}px: ${JSON.stringify(geometry)}`);
      assert(geometry.compact && Math.abs(geometry.labelGap - geometry.expectedGap) < 0.5 && geometry.truncated === (name !== 'a'),
        `Compact root row / long name ellipsis at ${width}px: ${JSON.stringify(geometry)}`);
      const empty = section.getByText('No files or folders', {exact:true});
      await toggle.click();
      assert(!await empty.isVisible() && !await section.getByRole('tree').isVisible(), 'Empty help must collapse with the tree');
      await toggle.click();
      assert(await empty.isVisible(), 'Expanding an empty section restores its help');
    }
    await folderMenu('Close folder');
  }
  result.folderNamesReadable = true;
  // Presentation stress uses only read-only browse fixtures; no folder/document is opened.
  const longName = '한글 English 프로젝트 문서와 설계 자료를 모아둔 아주 긴 폴더 이름 '.repeat(3).trim();
  const browseEntries = Array.from({length:130}, (_, index) => ({name:`${index} ${longName}`, path:folder + sep + index, kind:'folder'}));
  await resizeViewport({width:1440, height:900});
  let releaseDates;
  const dates = new Promise(resolve => { releaseDates = resolve; });
  let holdDates = true;
  await page.route('**/api/folder-browse?*', async route => {
    let entries = browseEntries;
    if (holdDates && !route.request().url().includes('metadata=0')) {
      await dates;
      entries = browseEntries.map((entry, index) => ({...entry, modifiedAt:new Date(2026, 0, 1, 0, 130 - index).toISOString()}));
    }
    await route.fulfill({json:{path:folder, crumbs:[{name:'folder-navigation', path:folder}], entries}});
  });
  await page.route('**/api/folder-places', route => route.fulfill({json:{places:[{name:longName, path:folder, kind:'root'}]}}));
  await openFolderPicker(page);
  await field.fill(folder + sep);
  await option(browseEntries[0].name).waitFor();
  // The first row is usable before stats finish. Date sorting must apply when they arrive.
  await dialog.getByRole('button', {name:/^Date modified/}).click();
  await expect(dialog.getByRole('option').first()).toHaveAccessibleName(browseEntries[0].name);
  releaseDates();
  await expect(dialog.getByRole('option').first()).toHaveAccessibleName(browseEntries.at(-1).name);
  holdDates = false;
  await dialog.getByRole('button', {name:/^Name/}).click();
  await dialog.getByTitle(folder, {exact:true}).first().waitFor();
  for (const width of [1440, 640]) {
    await resizeViewport({width, height:667});
    // A same-value fill does not dispatch a user edit, so explicitly reset the active entry.
    await field.fill('');
    await field.fill(folder + sep);
    await option(browseEntries[0].name).waitFor();
    await dialog.evaluate(async element => { await document.fonts.ready; await Promise.all(element.getAnimations().map(animation => animation.finished)); });
    const bounds = await dialog.evaluate(element => {
      const list = element.querySelector('[role=listbox]');
      const viewport = list.closest('.folder-picker-scroll');
      return {overflow:element.scrollWidth > element.clientWidth, pageOverflow:document.documentElement.scrollWidth > innerWidth,
        listScrollable:viewport.scrollHeight > viewport.clientHeight, listHeight:viewport.clientHeight, rowHeight:list.firstElementChild.clientHeight};
    });
    assert(!bounds.overflow && !bounds.pageOverflow && bounds.listScrollable && bounds.listHeight >= bounds.rowHeight,
      `Long names and a long child list must stay within the usable scrollable picker at ${width}px: ${JSON.stringify(bounds)}`);
    await field.focus();
    await field.press('ArrowUp');
    const lastId = await field.getAttribute('aria-activedescendant');
    assert(lastId && await page.locator(`[id="${lastId}"]`).innerText() === browseEntries.at(-1).name,
      'Keyboard navigation must reach the last child with a long name');
    await expect(page.locator(`[id="${lastId}"]`)).toBeInViewport();
    await open.scrollIntoViewIfNeeded();
    const reachable = await open.evaluate(button => {
      const rect = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    });
    assert(reachable, 'Open stays reachable by dialog scrolling with long shortcut names');
  }
  await field.press('Escape');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  await page.unrouteAll();
  result.longPickerNamesAndScroll = true;
  for (const [name, passed] of Object.entries(result)) assert(passed, `${name} failed`);
  return {...result, captureMetadata};
}
