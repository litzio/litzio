// Root section preferences and overlapping explicit folder Opens.
async (page, { openFolderPicker, openPath, waitForActivePath }) => {
  const ready = (target = page) => target.locator('[data-testid="document-start"], [data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
  const origin = page.url().split('/').slice(0, 3).join('/');
  const defaultPath = (await (await page.request.get(`${origin}/api/document`, { headers: { Connection: "close" } })).json()).path;
  const sep = defaultPath.includes('\\') ? '\\' : '/';
  const root = defaultPath.split(sep).slice(0, -4).join(sep);
  const a = [root, 'tmp', 'folder-navigation'].join(sep);
  const b = [root, 'tmp', 'folder-memory-b'].join(sep);
  const c = [root, 'tmp', 'folder-memory-c'].join(sep);
  const failures = [];
  const check = (condition, message) => { if (!condition) failures.push(message); };
  const same = (actual, expected) => JSON.stringify(actual) === JSON.stringify(expected);
  const roots = (target = page) => target.locator('[data-testid="folder"] .sidebar-folder-name').evaluateAll(nodes => nodes.map(node => node.title));
  const remembered = () => page.evaluate(() => JSON.parse(localStorage.getItem("litzio.openFolders.v2") ?? '[]'));
  const waitRoots = (expected, target = page) => target.waitForFunction(expected => JSON.stringify([...document.querySelectorAll('[data-testid="folder"] .sidebar-folder-name')].map(node => node.title)) === JSON.stringify(expected), expected, {timeout:15000});
  const reload = async expected => {
    const stored = await remembered();
    await page.reload();
    await ready();
    await waitRoots(stored);
    check(same(await roots(), expected), `Reload restored ${JSON.stringify(await roots())}, expected ${JSON.stringify(expected)}`);
  };
  const seed = async (saved, collapsed = []) => {
    await page.evaluate(({saved, collapsed}) => {
      localStorage.setItem("litzio.openFolders.v2", JSON.stringify(saved));
      localStorage.setItem("litzio.collapsedFolderSections.v2", JSON.stringify(collapsed));
      localStorage.removeItem("litzio.openTabs.v2");
    }, {saved, collapsed});
    await page.reload();
    await ready();
  };
  const section = (path, target = page) => target.getByTestId('folder').filter({has:target.locator('.sidebar-folder-name').getByText(path.split(sep).pop(), {exact:true})});
  const menu = async (path, name, target = page) => {
    await target.bringToFront();
    await section(path, target).getByRole('button', {name:'More actions', exact:true}).click();
    await target.getByRole('menuitem', {name, exact:true}).click();
  };
  const startOpen = async (path, target = page) => {
    await openFolderPicker(target);
    await target.getByTestId('folder-path').fill(path);
    await target.getByTestId('folder-open').click();
  };
  const hold = async path => {
    let release, started;
    const gate = new Promise(resolve => { release = resolve; });
    const requested = new Promise(resolve => { started = resolve; });
    const handler = async route => {
      const query = Object.fromEntries(route.request().url().split('?')[1].split('&').map(part => part.split('=').map(value => decodeURIComponent(value.replaceAll('+', ' ')))));
      if (query.root !== path || query.path !== undefined) return route.fallback();
      const response = await route.fetch({ headers: { ...route.request().headers(), Connection: "close" } });
      started();
      await gate;
      await route.fulfill({response});
    };
    await page.route('**/api/folder?*', handler);
    return {requested:() => Promise.race([requested, page.waitForTimeout(15000).then(() => { throw new Error(`Listing did not start: ${path}`); })]),
      release, dispose:async () => { release(); await page.unroute('**/api/folder?*', handler); }};
  };

  const toggle = (path, target = page) => section(path, target).getByRole('button', {name:/^(Collapse|Expand) folder /});
  const collapsed = () => page.evaluate(() => JSON.parse(localStorage.getItem("litzio.collapsedFolderSections.v2") ?? '[]'));
  const checkCollapsed = async (expected, context) => {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    check(same(await collapsed(), expected), `${context}: collapsed preference ${JSON.stringify(await collapsed())}, expected ${JSON.stringify(expected)}`);
  };
  // Only root section visibility survives Reload; the initial document reveal must respect it.
  await page.addInitScript(() => {
    window.sectionPreferenceWrites = 0;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === "litzio.collapsedFolderSections.v2") window.sectionPreferenceWrites++;
      return setItem.call(this, key, value);
    };
  });
  await seed([a]);
  await waitRoots([a]);
  await openPath(page, [a, 'index.md'].join(sep));
  await toggle(a).click();
  await checkCollapsed([a], 'Collapse remembers the root');
  await reload([a]);
  await waitForActivePath(page, [a, 'index.md'].join(sep));
  check(await toggle(a).getAttribute('aria-expanded') === 'false', 'Reload must restore the active document section collapsed');
  check(await page.evaluate(() => window.sectionPreferenceWrites) === 0, 'Startup folder/tab restoration must not write collapse preferences');
  if (failures.length) throw new Error(failures.join('\n'));
  await toggle(a).click();
  await reload([a]);
  check(await toggle(a).getAttribute('aria-expanded') === 'true', 'Expanded section survives Reload');
  await toggle(a).click();
  await startOpen(a);
  await page.getByRole('dialog').waitFor({state:'detached'});
  check(await toggle(a).getAttribute('aria-expanded') === 'false', 'Same-root Open relists without resetting remembered collapse');
  await menu(a, 'Close folder');
  await checkCollapsed([], 'Close removes collapse memory');
  await startOpen(a);
  await page.getByRole('dialog').waitFor({state:'detached'});
  check(await toggle(a).getAttribute('aria-expanded') === 'true', 'Close then Open starts expanded');

  // Restoration only filters applicability. Prune stale records on the next explicit write.
  const absent = [a, 'missing-folder'].join(sep);
  await seed([a, absent], [a, absent, c]);
  await waitRoots([a]);
  await ready();
  await checkCollapsed([a, absent, c], 'Restoration alone never rewrites collapse memory');
  check(await page.evaluate(() => window.sectionPreferenceWrites) === 0, 'Failed restoration must not write collapse preferences');
  await toggle(a).click();
  await checkCollapsed([], 'User change prunes missing and no-longer-open roots');

  // User section changes before a later restored root answers must not lose either state.
  for (const initiallyCollapsed of [false, true]) {
    const pendingSection = await hold(b);
    try {
      const saved = initiallyCollapsed ? [a, b] : [b];
      await seed([a, b], saved);
      await pendingSection.requested();
      await waitRoots([a]);
      await toggle(a).click();
      await checkCollapsed(saved, 'Section persistence waits for folder restoration');
      pendingSection.release();
      await waitRoots([a, b]);
      await ready();
      await checkCollapsed(initiallyCollapsed ? [b] : [a, b], 'Deferred write uses the complete restored list');
      check(await toggle(a).getAttribute('aria-expanded') === String(initiallyCollapsed) && await toggle(b).getAttribute('aria-expanded') === 'false',
        'Restoration preserves the user section change and the pending root collapse');
      await reload([a, b]);
    } finally { await pendingSection.dispose(); }
  }

  // #370: another tab overwrites a value this tab wrote before. Same-value reveal must write again.
  await seed([a]);
  await waitRoots([a]);
  const otherSectionTab = await page.context().newPage();
  try {
    await otherSectionTab.goto(page.url());
    await ready(otherSectionTab); await waitRoots([a], otherSectionTab);
    await toggle(a).click(); await toggle(a).click();
    await checkCollapsed([], 'First tab writes expanded');
    await toggle(a, otherSectionTab).click();
    await checkCollapsed([a], 'Second tab writes collapsed');
    check(await toggle(a).getAttribute('aria-expanded') === 'true', 'Other tabs do not change the live section');
    await openPath(page, [a, 'notes.md'].join(sep));
    await waitForActivePath(page, [a, 'notes.md'].join(sep));
    await checkCollapsed([], 'Reveal writes current expansion even when this tab last wrote the same value');
    await reload([a]);
    check(await toggle(a).getAttribute('aria-expanded') === 'true', 'Reveal expansion survives Reload');
    await toggle(a, otherSectionTab).click(); // expanded in tab two
    await toggle(a, otherSectionTab).click(); // collapsed again
    await toggle(a).click(); await toggle(a).click();
    await checkCollapsed([], 'Explicit expand overwrites the other tab collapse');
  } finally { await otherSectionTab.close(); }

  // Explicit Opens share their starting render but must retain both successful completions.
  const startScreen = route => route.fulfill({json:{start:true}});
  // Exercise the recent-folder fallback after opening documents earlier in this scenario.
  await page.evaluate(() => localStorage.removeItem("litzio.recentDocuments.v1"));
  await page.route('**/api/document', startScreen);
  try {
    for (const [reverse, storageBlocked] of [[false, false], [true, false], [false, true], [true, true]]) {
      await page.evaluate(saved => localStorage.setItem("litzio.recentFolders.v2", JSON.stringify(saved)), [a, c]);
      await seed([]);
      if (storageBlocked) await page.evaluate(() => {
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key, value) {
          if (key === "litzio.recentFolders.v2") throw new Error('Preference storage disabled');
          return setItem.call(this, key, value);
        };
      });
      const openingB = await hold(b);
      const openingC = await hold(c);
      try {
        const recent = page.getByTestId('document-start');
        await recent.getByTitle(c, {exact:true}).click();
        await openingC.requested();
        await startOpen(b);
        await openingB.requested();
        const first = reverse ? c : b;
        const last = reverse ? b : c;
        (reverse ? openingC : openingB).release();
        await waitRoots([first]);
        (reverse ? openingB : openingC).release();
        await waitRoots([first, last]);
        await page.getByRole('dialog').waitFor({state:'detached'});
        const expected = [last, first, a];
        const checkRecent = async context => {
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("litzio.recentFolders.v2") ?? '[]'));
          const shown = await page.getByTestId('document-start').locator('button[title]').evaluateAll(nodes => nodes.map(node => node.title));
          const expectedSaved = storageBlocked ? [a, c] : expected;
          check(same(saved, expectedSaved), `${context}: recent stored ${JSON.stringify(saved)}, expected ${JSON.stringify(expectedSaved)}`);
          check(same(shown, expected), `${context}: recent displayed ${JSON.stringify(shown)}, expected ${JSON.stringify(expected)}`);
        };
        await checkRecent('Concurrent Open');
        if (!storageBlocked) {
          await reload([first, last]);
          await checkRecent('Concurrent Open after Reload');
        }
      } finally {
        await openingB.dispose();
        await openingC.dispose();
        if (storageBlocked) { await page.reload(); await ready(); }
      }
    }
  } finally { await page.unroute('**/api/document', startScreen); }

  if (failures.length) throw new Error(failures.join('\n'));
  return { sectionPreferences: true, concurrentRecentOpens: true, recentStorageUnavailable: true };
}
