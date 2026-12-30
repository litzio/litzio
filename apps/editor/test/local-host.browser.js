// Local daemon observation remains usable after remote registration UI is removed.
async (page, { closeSettingsDialog, expect, clickAndWaitForPageClose, screenshots, brand, waitForActivePath, assistantFixture }) => {
  const origin = page.url().split('/').slice(0,3).join('/');
  const health = await page.evaluate(async()=>({protocolVersion:(await import('/shared/daemon-version.ts')).DAEMON_PROTOCOL,productVersion:'test'}));
  await page.route('**/daemon/health',route=>route.fulfill({json:health}));
  let online = true, release;
  let pluginSdkVersion = '0.31.0';
  let account = 'Fixture account';
  const initial = new Promise(resolve => { release = resolve; });
  await page.route('**/api/host-capabilities', async route => {
    await initial;
    return route.fulfill(online ? {json:{fileDeletion:'trash',pluginSdkVersion,identity:{runAs:account}}} : {status:503,json:{error:'Local Host unavailable'}});
  });
  const bridge = await page.context().addInitScript(({version,prefix}) => {
    localStorage.setItem(prefix+'.theme','light');localStorage.setItem(prefix+'.uiLanguage','en');
    const connection=()=>Promise.resolve({url:location.origin,productVersion:version,desktopVersion:version});
    window.litzioDesktop={hostConnection:connection,reconnectDaemon:connection,startup:async()=>({}),
      setTheme:async()=>true,setWindowBackground:async()=>{},reportPendingWork:pending=>{window.pendingWork=pending;},info:async()=>({version,channel:'beta',updatesSupported:false,update:{phase:'idle'}}),
      launchAtLogin:async()=>null,
      signedInUser:()=>new Promise(resolve=>{window.answerUser=resolve;}),
      daemonInfo:async()=>({state:'running',url:location.origin,launcher:'desktop',productVersion:version,protocolVersion:'1',pid:1,startedAt:'2026-11-18T00:00:00Z',daemonHome:'daemon-home',executable:'litzio',roots:[],nonLoopback:false}),cliIntegration:async()=>{
        if (!window.cliRead) { await new Promise(resolve=>window.failCli=resolve); throw new Error('Error invoking remote method desktop:cli-state: powershell.exe -EncodedCommand '+ 'QUJD'.repeat(60)+' #< CLIXML'); }
        return {status:'off'};
      },
      onUpdateState:()=>()=>{},onRestartCheck:check=>{window.restartCheck=check;return ()=>{delete window.restartCheck;};}};
  },{version:health.productVersion,prefix:brand.storagePrefix});
  await page.reload();
  const status=page.locator('.activity-bar-status');
  await expect(status).toHaveAttribute('data-tone','progress');release();
  await expect(status).toHaveAttribute('data-tone','ok');
  await page.setViewportSize({width:1440,height:1000});
  const userButton=page.getByRole('button',{name:'User info',exact:true}), userCard=page.getByRole('dialog',{name:'User info',exact:true});
  await expect(userButton).toHaveCount(0);
  await page.mouse.move(720,500);
  for(const theme of ['light','dark']) {
    await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;document.documentElement.dataset.accent='plum';},theme);
    await expect(status).toHaveCSS('background-color',theme==='light'?'rgb(20, 115, 75)':'rgb(112, 212, 165)');
    if(screenshots) await page.screenshot({path:`tmp/status-host-${theme}.png`,mask:[page.locator('.sidebar-folder-header'),page.locator('.document-location')]});
  }
  await page.evaluate(()=>document.documentElement.dataset.theme='light');
  online=false;await expect(status).toHaveAttribute('data-tone','error',{timeout:12000});
  online=true;await expect(status).toHaveAttribute('data-tone','ok',{timeout:12000});
  await expect(page.getByLabel('Host',{exact:true})).toHaveCount(0);
  const capture=async name=>{if(screenshots){await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:`docs/design/assets/single-host-connection/after-${name}.png`,mask:[page.locator('.document-location'),page.locator('.sidebar-folder-header'),page.locator('.document-start-folder-path')]});}};
  await page.getByRole('button',{name:'Close technical-document.md',exact:true}).click();
  await page.getByTestId('document-start').waitFor();
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  await expect(page.getByTestId('settings-dialog').getByRole('button',{name:'Hosts',exact:true})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Appearance & language',exact:true})).toBeVisible();
  await capture('settings');
  // The account row's former hover explanation lives with the background service facts.
  await page.getByTestId('settings-dialog').getByRole('button',{name:'About',exact:true}).click();
  const cliStatus = page.getByTestId('cli-status');
  const refresh = page.getByRole('button',{name:'Refresh status',exact:true});
  await expect(cliStatus).toHaveText('Loading…');
  await page.evaluate(()=>window.failCli());
  await expect(cliStatus).toHaveText('Check failed');
  await expect(page.getByTestId('cli-problem')).toHaveText('Could not check CLI status.');
  await page.evaluate(()=>window.cliRead=true);
  await refresh.click();
  await expect(cliStatus).toHaveText('Off');
  await expect(refresh).toHaveCount(0);
  const runAs=page.getByTestId('settings-dialog').locator('dl').filter({has:page.getByText('Run as',{exact:true})});
  await expect(runAs).toContainText('Fixture account');
  await expect(runAs).toContainText("This Host performs file operations and assistant execution with this account's permissions.");
  const sdkRow = page.getByTestId('settings-dialog').locator('dl').filter({has:page.getByText('Plugin SDK',{exact:true})});
  await expect(sdkRow).toContainText('0.31.0');
  // Everything above was shown and used while the user lookup had no answer.
  const settingsDialog=page.getByTestId('settings-dialog');
  const person=settingsDialog.getByRole('region',{name:'User',exact:true});
  const loadingUser=settingsDialog.locator('dl').filter({has:page.getByText('User',{exact:true})});
  await expect(loadingUser).toContainText('Loading…');
  await page.evaluate(()=>window.answerUser(null));
  await expect(loadingUser).toHaveCount(0);
  await expect(person).toHaveCount(0);
  await expect(runAs.locator('dd')).toHaveText('Fixture account');
  // Reopening About asks again. A user other than the Host's account does not name that account.
  await settingsDialog.getByRole('button',{name:'Updates',exact:true}).click();
  await settingsDialog.getByRole('button',{name:'About',exact:true}).click();
  // A late answer must not move existing actions.
  const greeting=page.locator('.document-start-title'), userMark=page.locator('.user-button .user-mark');
  const startButtons=()=>page.getByTestId('document-start').evaluate(start=>[...start.querySelectorAll('button:not(.user-button)')].map(button=>{const {x,y,width,height}=button.getBoundingClientRect();return [x,y,width,height];}));
  const beforeUser=await startButtons();
  expect(beforeUser.length).toBeGreaterThan(0);
  await expect(greeting).toHaveText('Start a document');
  await expect(userMark).toHaveCount(0);
  await page.evaluate(()=>window.answerUser({account:'EXAMPLE\\gildong',name:'홍길동',title:'책임',department:'개발팀',email:'gildong@example.com',initials:{name:'길동',surname:'홍'}}));
  await expect(person.locator('dl')).toHaveText([/Name.*홍길동/,/Department.*개발팀/,/Job title.*책임/,/Email.*gildong@example.com/]);
  await expect(greeting).toHaveText('Welcome, 홍길동');
  expect(await startButtons()).toEqual(beforeUser);
  // Person icon hides both the name and the trigger.
  await expect(userMark).toHaveText('길동');
  const markChoice=page.getByTestId('user-mark');
  await expect(markChoice).toHaveValue('name');
  await markChoice.selectOption('surname');
  await expect(userMark).toHaveText('홍');
  await expect(greeting).toHaveText('Welcome, 홍길동');
  await page.evaluate(()=>{
    const original=Storage.prototype.setItem;
    window.restoreStorage=()=>{Storage.prototype.setItem=original;};
    Storage.prototype.setItem=function(key,value){if(key==='litzio.userMark')throw Error('Storage refused');return original.call(this,key,value);};
  });
  await markChoice.selectOption('person');
  await expect(userMark).toHaveCount(0);
  await expect(page.getByRole('alert').filter({hasText:'The greeting choice could not be saved.'})).toBeVisible();
  await page.evaluate(()=>window.restoreStorage());
  await markChoice.selectOption('name');
  await expect(page.getByRole('alert').filter({hasText:'The greeting choice could not be saved.'})).toHaveCount(0);
  // Another window's choice arrives as a storage event.
  await page.evaluate(()=>{
    localStorage.setItem('litzio.userMark','person');
    window.dispatchEvent(new StorageEvent('storage',{key:'litzio.userMark',newValue:'person',storageArea:localStorage}));
  });
  await expect(markChoice).toHaveValue('person');
  await expect(greeting).toHaveText('Start a document');
  await expect(userMark).toHaveCount(0);
  await expect(runAs.locator('dd')).toHaveText('Fixture account');
  if (screenshots) {
    await page.screenshot({path:'tmp/plugin-settings-2125/about-1440-light.png',mask:[page.locator('.document-location'),page.locator('.sidebar-folder-header'),page.locator('.document-start-folder-path')]});
  }
  pluginSdkVersion = '9.8.7';
  account = 'example\\GILDONG';
  await expect(sdkRow).toContainText('9.8.7',{timeout:12000});
  await expect(runAs.locator('dd > *')).toHaveText(['홍길동 · 책임 · 개발팀','example\\GILDONG']);
  const plugins = route => route.request().method() === 'GET'
    ? route.fulfill({json:{plugins:[{id:'fixture.sdk',name:'SDK fixture',enabled:false,running:false}]}})
    : route.fallback();
  await page.route('**/api/plugins', plugins);
  await closeSettingsDialog(page);
  await page.getByTestId('activity-bar').getByRole('button',{name:'Plugins',exact:true}).click();
  await page.locator('#sidebar-plugins').getByRole('button',{name:'SDK fixture'}).click();
  await page.locator('.plugin-pane summary').click();
  const sdk = page.getByText(/^Plugin SDK /);
  await expect(sdk).toHaveText('Plugin SDK 9.8.7');
  online = false;
  await expect(status).toHaveAttribute('data-tone','error',{timeout:12000});
  await expect(sdk).toHaveCount(0);
  pluginSdkVersion = undefined;
  online = true;
  await expect(status).toHaveAttribute('data-tone','ok',{timeout:12000});
  await expect(sdk).toHaveCount(0);
  await page.locator('#tab-plugins').press('Delete');
  await page.getByRole('button',{name:'Expand Explorer',exact:true}).click();
  await page.unroute('**/api/plugins', plugins);
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  await page.getByRole('button',{name:'About',exact:true}).click();
  await expect(sdkRow).toHaveCount(0);
  await closeSettingsDialog(page);
  // A new start asks for the user by itself, keeps the choice, and the card still tells everything the user opened it for.
  const withoutDocument=route=>route.request().method()==='GET'?route.fulfill({json:{start:true}}):route.continue();
  await page.route(/\/api\/document$/,withoutDocument);
  const recentPath=assistantFixture.document.replace(/[\\/][^\\/]+$/, '');
  // The focus check below uses the start screen's recent-folder fallback.
  await page.evaluate(path=>{
    localStorage.removeItem('litzio.recentDocuments.v1');
    localStorage.setItem('litzio.recentFolders.v2',JSON.stringify([path]));
  },recentPath);
  await page.reload();
  await page.getByTestId('document-start').waitFor();
  await page.waitForFunction(()=>!!window.answerUser);
  await page.evaluate(()=>window.answerUser({account:'EXAMPLE\\gildong',name:'홍길동',title:'책임',department:'개발팀',email:'gildong@example.com',initials:{name:'길동',surname:'홍'}}));
  await expect(userButton).toHaveCount(0);
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  await settingsDialog.getByRole('button',{name:'About',exact:true}).click();
  await expect(markChoice).toHaveValue('person');
  await markChoice.selectOption('name');
  await closeSettingsDialog(page);
  await expect(userButton).toHaveCSS('width','36px');
  await expect(userButton).toHaveCSS('height','36px');
  await page.setViewportSize({width:640,height:260});
  await userButton.press('Enter');
  await expect(userCard).toBeInViewport({ratio:1});
  await userCard.getByRole('button',{name:'View in Settings',exact:true}).scrollIntoViewIfNeeded();
  await expect(userCard).toContainText('홍길동책임 · 개발팀');
  await expect(userCard).toContainText('gildong@example.com');
  await expect(userCard).toContainText('AccountEXAMPLE\\gildong');
  await expect(userCard).toContainText('Windows account information');
  await expect(userMark).toHaveText('길동');
  await page.keyboard.press('Escape');
  await expect(userButton).toBeFocused();
  await page.setViewportSize({width:1440,height:1000});
  await userButton.click();
  await page.mouse.click(190,400);
  await expect(userCard).toHaveCount(0);
  await expect(userButton).toBeFocused();
  // Clicking the empty start canvas focuses its scroll viewport, unlike empty Explorer space.
  await page.setViewportSize({width:1920,height:1080});
  const serviceButton=page.getByRole('button',{name:/^Background service — /});
  const serviceCard=page.getByRole('dialog',{name:'Background service',exact:true});
  const themeButton=page.getByRole('button',{name:/^Color mode:/});
  const recent=page.getByTestId('document-start').getByTitle(recentPath);
  await expect(page.locator('#document-start-recent')).toHaveCSS('font-size','16px');
  await expect(page.locator('#sidebar-recent-label')).toHaveCSS('font-size','14px');
  await expect(recent.locator('.document-start-folder-name')).toHaveCSS('font-weight','400');
  for (const [trigger,card,target] of [[userButton,userCard,themeButton],[serviceButton,serviceCard,recent]]) {
    await trigger.click();
    await expect(card).toBeVisible();
    await page.mouse.click(1500,500);
    await expect(card).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(card).toBeVisible();
    await target.click();
    await expect(card).toHaveCount(0);
    await expect(target).toBeFocused();
  }
  await page.setViewportSize({width:1440,height:1000});
  await userButton.click();
  await userCard.getByRole('button',{name:'View in Settings',exact:true}).click();
  await expect(userCard).toHaveCount(0);
  await expect(person).toBeVisible();
  await markChoice.selectOption('name');
  await closeSettingsDialog(page);
  await expect(userButton).toBeFocused();
  await expect(greeting).toBeVisible();
  await page.evaluate(()=>localStorage.removeItem('litzio.userMark'));
  await page.unroute(/\/api\/document$/,withoutDocument);
  await page.route('**/api/assistant/settings',route=>route.fulfill({json:{provider:'codex',model:'fixture',reasoningEffort:'low',permissionMode:'opened-folders'}}));
  await page.route('**/api/assistant/models*',route=>route.fulfill({json:{provider:'codex',models:[{id:'fixture',model:'fixture',displayName:'Fixture model',supportedReasoningEfforts:[{reasoningEffort:'low'}],defaultReasoningEffort:'low'}]}}));
  await page.route('**/api/assistant/diagnostics*',route=>route.fulfill({json:{connected:true,account:'Fixture'}}));
  await page.getByRole('button',{name:'Assistant',exact:true}).click();
  await expect(page.locator('.assistant-panel')).toBeVisible();
  await expect(page.getByRole('dialog',{name:'Select Host',exact:true})).toHaveCount(0);
  await capture('assistant');

  // An Explorer action on a same-path document must retain its open session's connection.
  await page.getByRole('button',{name:'Close assistant',exact:true}).click();
  await page.getByRole('treeitem',{name:'document.md',exact:true}).click();
  await waitForActivePath(page,assistantFixture.document);
  await page.locator('[data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
  const originalTab = await page.locator('[data-document-tab][data-active=true]').getAttribute('data-document-tab');
  const dirty = {name:'document.md, Unsaved changes',exact:true};
  await page.locator('.document-editor:visible p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Before reconnect.');
  const tab = page.getByRole('tab',dirty);
  await expect(tab).toBeVisible();
  const move = page.getByRole('menuitem',{name:'Move to new window',exact:true});
  const replacement = 'http://replacement.invalid';
  let replacementWrites = 0;
  await page.route(replacement+'/**',async route=>{
    const req=route.request(),suffix=req.url().slice(replacement.length);
    const cors={'access-control-allow-origin':origin,'access-control-allow-methods':'GET,POST,PUT,DELETE,OPTIONS','access-control-allow-headers':'content-type'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
    if(req.method()!=='GET') {replacementWrites++;return route.fulfill({status:409,headers:cors,json:{error:'Replacement write refused by fixture'}});}
    const response=await route.fetch({url:origin+suffix,headers:{...req.headers(),Connection:'close'}});
    await route.fulfill({response,headers:{...response.headers(),...cors}});
  });
  await page.evaluate(async url=>(await import('/src/host-client.ts')).setDesktopHost(url),replacement);
  await tab.click({button:'right'});
  await expect(move).toBeDisabled();
  await page.keyboard.press('Escape');
  const row=page.getByRole('treeitem',{name:'document.md',exact:true});
  await row.click({button:'right'});
  await page.getByRole('menuitem',{name:'Rename…',exact:true}).click();
  const fileName=page.getByTestId('sidebar').getByRole('textbox',{name:'File name',exact:true});
  await fileName.fill('must-not-rename');
  await fileName.press('Enter');
  const staleConnection='The Host connection changed. This operation belongs to the previous connection; reopen it explicitly.';
  await expect(fileName).toHaveAccessibleDescription(staleConnection);
  await expect(page.getByRole('alert').filter({hasText:staleConnection})).toBeVisible();
  expect(replacementWrites).toBe(0);
  await expect(page.locator(`[data-document-tab="${originalTab}"]`)).toHaveCount(1);
  await fileName.press('Escape');
  await page.evaluate(async url=>(await import('/src/host-client.ts')).setDesktopHost(url),origin);
  await expect(status).toHaveAttribute('data-tone','ok');
  await tab.click({button:'right'});
  await expect(move).toBeEnabled();
  const popup = page.waitForEvent('popup');
  await move.click();
  const child = await popup;
  try {
    await expect(child.locator('.document-editor')).toContainText('Before reconnect.');
    await expect(tab).toHaveCount(0);
    // Commit the primary shell while the detached document is dirty.
    await page.getByRole('button',{name:'Collapse Explorer'}).click();
    await expect(page.getByRole('button',{name:'Expand Explorer'})).toBeVisible();
    expect(await child.evaluate(()=>window.pendingWork)).toBe(true);
    expect(await page.evaluate(()=>window.restartCheck().ok)).toBe(false);
    expect(await page.evaluate(()=>window.pendingWork)).toBe(false);
    await child.getByRole('tab',dirty).click({button:'right'});
    await clickAndWaitForPageClose(child.getByRole('menuitem',{name:'Return to main window',exact:true}));
    await expect(tab).toBeVisible();
    expect(await page.evaluate(()=>window.pendingWork)).toBe(true);
  } finally {
    await bridge.dispose();
    if (!child.isClosed()) await child.close();
  }
}
