// Startup precedence, partial restoration, and pending document reads.
async (page, { expectChildErrors, openPath, activeDocument, expect, showNotifications }) => {
  const check = (value, message) => { if (!value) throw new Error(message); };
  const origin = page.url().split('/').slice(0, 3).join('/');
  const loaded = await (await page.request.get(`${origin}/api/document`, { headers: { Connection: "close" } })).json();
  const sep = loaded.path.includes('\\') ? '\\' : '/';
  const root = loaded.path.split(sep).slice(0, -4).join(sep);
  const file = name => [root, 'tmp', 'document-tabs', name].join(sep);
  const a = file('technical-1.md'), b = file('technical-2.md');
  const editor = () => activeDocument(page).locator('.document-editor');
  const ready = () => page.locator('[data-testid="document-start"], [data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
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
  await openPath(page, a);
  await page.evaluate(saved => localStorage.setItem("litzio.openTabs.v2", JSON.stringify(saved)), {paths:[a,b],activePath:a});

  // A default document that will not be used must not block either startup route.
  const startupFailures = [];
  let targetReads = 0;
  const countTarget = request => {
    if (request.method() === 'GET' && request.url().includes('/api/document?path=')) targetReads++;
  };
  const failedDefault = route => route.fulfill({status:400,json:{code:'native-metadata',error:'Default document unavailable'}});
  page.on('request',countTarget);
  await page.route('**/api/document',failedDefault);
  try {
    for (const explicit of [false,true]) {
      targetReads = 0;
      await page.goto(explicit ? `${origin}/?path=${encodeURIComponent(b)}` : origin); await ready();
      const names = await page.getByRole('tablist', {name:'Documents', exact:true}).getByRole('tab').locator('.document-tab-file').allTextContents();
      const expected = explicit ? ['technical-2.md'] : ['technical-1.md','technical-2.md'];
      if (JSON.stringify(names) !== JSON.stringify(expected) || targetReads === 0 || await page.getByTestId('error').count()) {
        startupFailures.push(`${explicit ? 'Explicit URL' : 'Remembered tabs'} depended on the unused default: tabs=${JSON.stringify(names)}, targetReads=${targetReads}`);
      }
    }
    // When the default actually is the fallback, its failure must still be visible.
    await page.evaluate(() => localStorage.removeItem("litzio.openTabs.v2"));
    await page.goto(origin);
    await expect(page.getByTestId('error')).toContainText('Default document unavailable');
    check(await page.getByRole('tablist', {name:'Documents', exact:true}).getByRole('tab').count() === 0 && (await page.getByTestId('error').innerText()).includes('Default document unavailable'), 'A real fallback failure lost its startup error');
  } finally {
    page.off('request',countTarget);
    await page.unroute('**/api/document',failedDefault);
    await page.evaluate(saved => localStorage.setItem("litzio.openTabs.v2",JSON.stringify(saved)), {paths:[a,b],activePath:a});
    await page.goto(origin); await ready();
  }
  check(startupFailures.length === 0,startupFailures.join('\n'));

  // A different browser tab may change storage. Session reports and Save leave that choice
  // alone, while even an explicit same-tab selection remembers this page's current list.
  const other = await page.context().newPage();
  try {
    await other.goto(origin); await other.locator('[data-testid="document-start"], [data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
    await other.getByRole('button',{name:'Close technical-1.md',exact:true}).click();
    await other.waitForFunction(path => JSON.parse(localStorage.getItem("litzio.openTabs.v2")).paths.length === 1 && JSON.parse(localStorage.getItem("litzio.openTabs.v2")).activePath === path, b);
    await page.getByTestId('save').click();
    await page.locator('[data-testid="status"][data-operation="saved"]').waitFor({state:'attached'});
    check(JSON.stringify(await memory()) === JSON.stringify({paths:[b],activePath:b}), 'Save overwrote another browser tab’s navigation memory');
    await activate('technical-1.md'); await flush();
    check(JSON.stringify(await memory()) === JSON.stringify({paths:[a,b],activePath:a}), 'An explicit same-tab selection did not replace stale shared memory');
  } finally { await other.close(); }
  for (const name of ['technical-2.md','technical-1.md']) await page.getByRole('button',{name:`Close ${name}`,exact:true}).click();
  await page.reload(); await ready();
  check(await page.getByTestId('document-start').isVisible() && await page.getByRole('tablist', {name:'Documents', exact:true}).getByRole('tab').count() === 0, 'Closing every tab did not survive Reload');

  // Mixed remembered paths are checked by the real Host. A held final response proves
  // startup cannot publish a partial list or write it back before all paths are checked.
  const missing = file('missing.md'), denied = file('denied.md'), nonnative = [root,'README.md'].join(sep);
  const saved = {paths:[a,missing,denied,nonnative,b,a.replaceAll(sep,sep === '\\' ? '/' : '\\')],activePath:missing};
  await page.evaluate(saved => localStorage.setItem("litzio.openTabs.v2",JSON.stringify(saved)), saved);
  let release, arrived;
  const gate = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { arrived = resolve; });
  const hold = async route => {
    const path = decodeURIComponent(route.request().url().split('?path=')[1] ?? '');
    if (path === denied) return route.fulfill({status:403,json:{error:'Path denied by Host'}});
    if (path !== b) return route.fallback();
    const response = await route.fetch({ headers: { ...route.request().headers(), Connection: "close" } }); arrived(); await gate; await route.fulfill({response});
  };
  await page.route('**/api/document?**',hold);
  try {
    await page.reload();
    await Promise.race([started,page.waitForTimeout(15000).then(() => { throw new Error('Restoration did not request the final remembered document'); })]);
    check(await page.getByRole('tablist', {name:'Documents', exact:true}).getByRole('tab').count() === 0 && JSON.stringify(await memory()) === JSON.stringify(saved), 'Pending restoration published or remembered an incomplete tab list');
    release(); await ready();
  } finally { release(); await page.unroute('**/api/document?**',hold); }
  check(JSON.stringify(await page.getByRole('tablist', {name:'Documents', exact:true}).getByRole('tab').locator('.document-tab-file').allTextContents()) === JSON.stringify(['technical-1.md','README.md','technical-2.md']), 'Missing/refused paths, text admission or Host aliases changed restored order/deduplication');
  check(await page.getByRole('tab',{name:'technical-1.md',exact:true}).getAttribute('aria-selected') === 'true', 'Missing active path did not fall back to the first surviving tab');
  check(!await page.getByTestId('error').count() && !await page.getByRole('dialog').count(), 'An excluded remembered path interrupted startup');
  await flush();
  check(JSON.stringify(await memory()) === JSON.stringify(saved) && await page.evaluate(() => window.tabMemoryWrites) === 0, 'Exclusion alone rewrote remembered paths');

  // A partial restore stays remembered until explicit navigation; close resumes persistence.
  await page.getByRole('button',{name:'Close technical-1.md',exact:true}).click();
  await expect.poll(async () => (await memory()).paths).toEqual([nonnative,b]);
  await activate('technical-2.md');
  await page.getByRole('tab',{name:'technical-2.md',exact:true}).click({button:'right'});
  await page.getByRole('menuitem',{name:'Open to the right',exact:true}).click();
  await page.getByRole('tab',{name:'README.md',exact:true}).click();
  let releaseOpen, openArrived, finishOpen;
  const openFinished = new Promise(resolve => { finishOpen=resolve; });
  const pendingOpen = new Promise(resolve => { openArrived=resolve; });
  const openGate = new Promise(resolve => { releaseOpen=resolve; });
  const delayedOpen = async route => {
    const target=decodeURIComponent(route.request().url().split('?path=')[1]??'');
    if(target!==a)return route.fallback();
    const response=await route.fetch({headers:{...route.request().headers(),Connection:'close'}});
    openArrived();await openGate;await route.fulfill({response});finishOpen();
  };
  await page.route('**/api/document?**',delayedOpen);
  try {
    await page.locator(`[role="treeitem"][data-path=${JSON.stringify(a)}]`).click();
    await pendingOpen;
    await activate('technical-2.md');
    await editor().locator('p').first().click();await page.keyboard.press('Home');await page.keyboard.type('Saved while another read was pending. ');
    const savingGroup=page.locator('[data-editor-group]').filter({has:page.getByRole('tab',{name:/^technical-2\.md(?:, Unsaved changes)?$/})});
    await savingGroup.getByTestId('save').click();await expect(savingGroup.getByTestId('status')).toHaveAttribute('data-operation','saved');
    const kept=await editor().evaluate(node=>JSON.stringify(node.editor.getJSON()));
    // Another group's Open/Save remain usable; cancellation rejects the late admission.
    await openPath(page,file('technical-3.md'));
    await page.getByRole('button',{name:'Close technical-3.md',exact:true}).click();
    await activate('technical-2.md');
    await showNotifications(page);await page.getByRole('button',{name:'Cancel',exact:true}).click();
    releaseOpen();await openFinished;await flush();
    await expect(page.getByRole('tab',{name:'technical-1.md',exact:true})).toHaveCount(0);
    await expect.poll(()=>editor().evaluate(node=>JSON.stringify(node.editor.getJSON()))).toBe(kept);
  } finally {releaseOpen();await openFinished;await page.unroute('**/api/document?**',delayedOpen);}
  // The same read without navigation is bounded by the production timeout.
  let releaseTimeout;
  const timeoutGate=new Promise(resolve=>{releaseTimeout=resolve;});
  const timeoutRead=async route=>{
    if(decodeURIComponent(route.request().url().split('?path=')[1]??'')!==a)return route.fallback();
    const response=await route.fetch({headers:{...route.request().headers(),Connection:'close'}});
    await timeoutGate;await route.fulfill({response});
  };
  await page.route('**/api/document?**',timeoutRead);
  try {
    await page.locator(`[role="treeitem"][data-path=${JSON.stringify(a)}]`).click();
    await showNotifications(page);await expect(page.getByTestId('error')).toBeVisible({timeout:20000});
    releaseTimeout();await flush();
    await expect(page.getByRole('tab',{name:'technical-1.md',exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:'Dismiss error',exact:true}).click();
  } finally {releaseTimeout();await page.unroute('**/api/document?**',timeoutRead);}

  // An explicit URL request wins and still does not rewrite memory merely by starting.
  // Restore this case's original input after the explicit-close/navigation cases above.
  await page.evaluate(saved=>localStorage.setItem("litzio.openTabs.v2",JSON.stringify(saved)),saved);
  await page.goto(`${origin}/?path=${encodeURIComponent(b)}`); await ready();
  check(await page.getByRole('tablist', {name:'Documents', exact:true}).getByRole('tab').count() === 1 && await page.getByRole('tab',{name:'technical-2.md',exact:true}).count() === 1, 'Explicit URL did not take precedence over remembered tabs');
  check(JSON.stringify(await memory()) === JSON.stringify(saved), 'Explicit startup rewrote the remembered list');
  await page.getByRole('tab',{name:'technical-2.md',exact:true}).click(); await flush();
  check(JSON.stringify(await memory()) === JSON.stringify({paths:[b],activePath:b}), 'The first user action did not prune excluded paths');
  await page.goto(origin); await ready();
  await page.getByRole('button',{name:'Close technical-2.md',exact:true}).click();

  // Desktop exposes its explicit file argument through the first Host response. With
  // no argument it returns the start response, which allows normal tab restoration.
  const desktopPage = await page.context().newPage();
  try {
    await desktopPage.addInitScript(sample => {
      window.navigationWrites = 0;
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === 'litzio.openTabs.v2') window.navigationWrites++;
        return write.call(this, key, value);
      };
      // In development StrictMode closes and recreates the same web viewer on mount.
      window.webVisits = new Map();
      window.litzioDesktop = {
        reportPendingWork: pending => { window.pending = pending; },
        startup: async () => ({samples:{en:sample,ko:sample}, changes:{
          version:'0.0.7-beta.1', automatic:!sessionStorage.changesHandled,
          markdown:'### 그 밖의 수정\n\n- 문서 비교에서 YAML 문서 정보의 큰 정수가 달라졌는지 정확하게 확인합니다.',
          url:'https://github.com/litzio/litzio/releases/tag/v0.0.7-beta.1',
        }}),
        changesHandled: async () => { sessionStorage.changesHandled = 'yes'; },
        web: {subscribe:()=>()=>{},run:async (id,action,url)=>{
          if (action === 'navigate') window.webVisits.get(id).push(url);
          if (action === 'create') window.webVisits.set(id,[]);
          if (action === 'close') window.webVisits.delete(id);
        }},
        hostConnection: async () => ({url:location.origin, productVersion:"test", desktopVersion:"test"}),
        checkDaemon: async () => {},
        setTheme: async theme => theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches),
        setWindowBackground: async () => {},
        cliIntegration: async () => ({status:'off'}),
        setCliIntegration: async enabled => ({status:enabled ? 'installed' : 'off'}),
        info: async () => ({version:'0.0.7-beta.1',channel:'beta',updatesSupported:false,update:{phase:'idle'}}),
        launchAtLogin: async () => 'off',
        onUpdateState: () => () => {}, onRestartCheck: () => () => {},
      };
    }, loaded.path);
    await page.evaluate(saved => localStorage.setItem("litzio.openTabs.v2",JSON.stringify(saved)), {paths:[a,b],activePath:a});
    await desktopPage.goto(origin); await desktopPage.locator('[data-testid="document-start"], [data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
    check(await desktopPage.getByRole('tablist', {name:'Documents', exact:true}).getByRole('tab').count() === 1 && await desktopPage.getByRole('tab',{name:'technical-document.md',exact:true}).count() === 1, 'Desktop file argument did not take precedence');
    expect(await desktopPage.evaluate(() => sessionStorage.changesHandled)).toBe('yes');
    await desktopPage.route('**/api/document',route => route.fulfill({json:{start:true,samples:{ko:loaded.path,en:loaded.path}}}));
    await desktopPage.reload(); await desktopPage.locator('[data-testid="document-start"], [data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
    check(JSON.stringify(await desktopPage.getByRole('tablist', {name:'Documents', exact:true}).getByRole('tab').locator('.document-tab-file').allTextContents()) === JSON.stringify(['technical-1.md','technical-2.md']) && await desktopPage.getByRole('tab',{name:'technical-1.md',exact:true}).getAttribute('aria-selected') === 'true', 'Desktop startup without an argument did not restore tabs');
    await desktopPage.goto(`${origin}/?path=${encodeURIComponent(b)}`);
    await desktopPage.locator('[data-testid="document-start"], [data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
    check(await desktopPage.getByRole('tablist', {name:'Documents', exact:true}).getByRole('tab').count() === 1, 'URL did not override Desktop navigation memory');
    await desktopPage.getByRole('button',{name:'Close technical-2.md',exact:true}).click();
    check(await desktopPage.getByTestId('document-start').getByRole('button',{name:'Open sample document',exact:true}).isVisible(), 'URL startup lost Host sample information after the last close');
    await page.evaluate(saved => localStorage.setItem("litzio.openTabs.v2",JSON.stringify(saved)), {paths:[a,b],activePath:a});
    await desktopPage.route('**/api/document',failedDefault);
    expectChildErrors(desktopPage, origin + '/api/document');
    await desktopPage.goto(origin);
    await expect(desktopPage.getByTestId('error')).toContainText('Default document unavailable');
    check(await desktopPage.getByRole('tablist', {name:'Documents', exact:true}).getByRole('tab').count() === 0 && (await desktopPage.getByTestId('error').innerText()).includes('Default document unavailable'), 'A failed Desktop launch file silently fell back to remembered tabs');
    await desktopPage.goto(`${origin}/?path=${encodeURIComponent(b)}`);
    await desktopPage.locator('[data-testid="document-start"], [data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
    check(await desktopPage.getByRole('tab',{name:'technical-2.md',exact:true}).count() === 1 && !await desktopPage.getByTestId('error').count(), 'An explicit URL was blocked by a failed Desktop default');

    await desktopPage.unroute('**/api/document',failedDefault);
    const changes = desktopPage.getByRole('tab',{name:'Change history',exact:true});
    const panel = desktopPage.locator('#panel-changes');
    const restored = {paths:[a,b],activePath:a,web:[{after:2,url:'https://example.org/'}]};
    const recent = await desktopPage.evaluate(saved => {
      delete sessionStorage.changesHandled;
      localStorage.setItem('litzio.openTabs.v2',JSON.stringify(saved));
      return localStorage.getItem('litzio.recentDocuments.v1');
    },restored);
    await desktopPage.goto(origin);
    await expect(changes).toHaveAttribute('aria-selected','true');
    await expect(panel.locator('[data-read-only=true] h1')).toHaveText('Litzio 0.0.7-beta.1');
    await expect(panel.locator('h3')).toHaveAttribute('data-heading-number','1.');
    await expect(panel.locator('li')).toContainText('문서 비교');
    await expect(panel.locator('[contenteditable=true]')).toHaveCount(0);
    await expect(desktopPage.getByTestId('save')).not.toBeVisible();
    await desktopPage.getByRole('button',{name:'Close Change history',exact:true}).click();
    await expect(desktopPage.getByRole('tab',{name:'technical-1.md',exact:true})).toHaveAttribute('aria-selected','true');
    await expect(desktopPage.getByRole('tab',{name:'example.org',exact:true})).toHaveCount(1);
    expect(await desktopPage.evaluate(()=>({
      handled:sessionStorage.changesHandled, writes:window.navigationWrites, visits:[...window.webVisits.values()],
      recent:localStorage.getItem('litzio.recentDocuments.v1'), pending:window.pending,
    }))).toEqual({handled:'yes', writes:0, visits:[], recent, pending:false});
    expect(await memory()).toEqual(restored);

    for (let i = 0; i < 2; i++) {
      await desktopPage.locator('[data-open-settings]').click();
      await desktopPage.getByRole('button',{name:'Updates',exact:true}).click();
      await desktopPage.getByRole('button',{name:'Change history',exact:true}).click();
      await expect(changes).toHaveAttribute('aria-selected','true');
    }
    await panel.getByRole('button',{name:'View full release notes'}).click();
    await expect(desktopPage.getByRole('tab',{name:'github.com',exact:true})).toHaveAttribute('aria-selected','true');
    expect(await desktopPage.evaluate(()=>[...window.webVisits.values()])).toEqual([['https://github.com/litzio/litzio/releases/tag/v0.0.7-beta.1']]);

    // With no clean tabs, the recovery list must remain visible on Start.
    expect(await desktopPage.evaluate(async path => {
      delete sessionStorage.changesHandled;
      localStorage.setItem('litzio.openTabs.v2',JSON.stringify({paths:[],activePath:null}));
      const { recoveryStorage, RECOVERY_VERSION } = await import('/src/recovery-storage.ts');
      const id = 'startup-recovery';
      return recoveryStorage.write(id,await recoveryStorage.ticket(id,path),()=>({
        id, path, version:RECOVERY_VERSION, recordedAt:Date.now(), recoveryText:'Unsaved work', snapshot:{file:{path}},
      }));
    },a)).toBe(true);
    await desktopPage.reload();
    await expect(desktopPage.getByTestId('recovery-list')).toContainText('technical-1.md');
    await expect(changes).toHaveCount(0);
    expect(await desktopPage.evaluate(()=>sessionStorage.changesHandled)).toBe('yes');
    await desktopPage.evaluate(async () => (await import('/src/recovery-storage.ts')).recoveryStorage.delete('startup-recovery'));
  } finally { await desktopPage.close(); }
  await page.evaluate(saved => localStorage.setItem("litzio.openTabs.v2",JSON.stringify(saved)), {paths:[a,b],activePath:a});
  await page.reload(); await ready();
  for (const name of ['technical-2.md','technical-1.md']) await page.getByRole('button',{name:`Close ${name}`,exact:true}).click();
  // Disabled preference storage must not block ordinary Open/Close.
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key,value) {
      if (key === "litzio.openTabs.v2") throw new Error('Preference storage disabled');
      return write.call(this,key,value);
    };
  });
  await openPath(page,a);
  await page.getByRole('button',{name:'Close technical-1.md',exact:true}).click();
  check(await page.getByTestId('document-start').isVisible(), 'Disabled storage blocked tab navigation');
  await page.reload(); await ready();
  return { startupPrecedence: true, partialRestoration: true, pendingReads: true };
}
