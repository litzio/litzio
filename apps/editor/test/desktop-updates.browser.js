// The Desktop app's Editor UI with a stand-in for its bridge: Settings → Updates and About, the release channel,
// the title-strip Update button and the restart check the Desktop app asks before installing. The browser
// Editor without the bridge shows common recovery Settings only. Updater behavior itself is tested in apps/desktop.
// pnpm browser:test desktop-updates
async (page, { closeSettingsDialog, screenshots = false, fullLayout = true, openPath, brand, waitForExplorerLayout, expect }) => {
  page.setDefaultTimeout(15000);
  const check = (value, message) => { if (!value) throw new Error(message); };
  const ready = () => page.locator('[data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
  check(await page.getByRole('button', {name:'Settings', exact:true}).count() === 1, 'Common recovery Settings is missing');
  const pluginBell = page.locator('.shell-notifications .notification-center > button');
  const candidate = { id: 'fixture.weather', name: 'Weather', version: '2.0', contentId: 'first' };
  let updates = [candidate];
  const screens = route => route.fulfill({ json: { screens: [], updates } });
  const installed = route => route.fulfill({ json: { plugins: updates.map(item => ({
    id: item.id, name: item.name, version: '1.0', enabled: false, trusted: true,
    update: { available: true, currentVersion: '1.0', sourceVersion: item.version },
  })) } });
  await page.route('**/api/plugin-screens', screens);
  await page.route('**/api/plugins', installed);
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('plugins-changed')));
  await refresh();
  await expect(pluginBell).toHaveAttribute('aria-description', 'Notifications: Information, 1');
  await expect(page.getByText('Update available: Weather 2.0')).toBeHidden();
  await pluginBell.click();
  await expect(page.getByText('Update available: Weather 2.0')).toBeVisible();
  await page.getByRole('button', {name:'Manage plugins', exact:true}).click();
  await expect(page.getByRole('button', {name:'Update to 2.0', exact:true})).toBeVisible();
  await expect(page.getByRole('article',{name:'Weather'})).toBeVisible();
  await page.getByRole('button',{name:'Close Plugin: Weather',exact:true}).click();
  await expect(pluginBell).toHaveAttribute('aria-description', 'Notifications: none');
  updates = [{ ...candidate, contentId: 'second' }, { id: 'fixture.calendar', name: 'Calendar', version: null, contentId: 'another' }];
  await refresh();
  await expect(pluginBell).toHaveAttribute('aria-description', 'Notifications: Information, 1');
  // Opening the sidebar from a multi-plugin notice must leave tab fullscreen.
  await page.keyboard.press('F11');
  await expect(page.locator('.app-shell--fullscreen')).toBeVisible();
  await pluginBell.click();
  await expect(page.getByText('2 plugin updates available')).toBeVisible();
  // An unsuccessful update stays on its own row while the remaining updates proceed in order.
  const applied = [];
  let release;
  const firstUpdate = new Promise(resolve => { release = resolve; });
  const apply = async route => {
    const body = route.request().postDataJSON();
    if (body?.action !== 'update') return route.fallback();
    applied.push(body.id);
    if (body.id === candidate.id) {
      await firstUpdate;
      return route.fulfill({json:{receipt:{outcome:'failure'},error:'Fixture update was refused'}});
    }
    return route.fulfill({json:{receipt:{outcome:'success'}}});
  };
  await page.route('**/api/plugins', apply);
  await page.getByRole('button', {name:'Manage plugins',exact:true}).click();
  await expect(page.locator('.app-shell--fullscreen')).toHaveCount(0);
  const sidebar = page.locator('#sidebar-plugins');
  const pluginButton = page.getByTestId('activity-bar').getByRole('button',{name:'Plugins',exact:true});
  const morePlugins = sidebar.getByRole('button',{ name:'More',exact:true });
  await expect(page.locator('#panel-plugins')).toHaveCount(0);
  const all = page.getByRole('button',{name:'Update all (2)',exact:true});
  await all.click();
  try {
    await expect.poll(() => applied.length).toBe(1);
    await expect(sidebar.getByRole('status',{name:'Updating 1 of 2'})).toBeVisible();
    await expect(sidebar.getByRole('button',{name:'Check for updates'})).toBeDisabled();
    await pluginButton.click();
    await expect(sidebar).toBeHidden();
    expect(applied).toEqual([candidate.id]);
  } finally { release(); }
  await expect.poll(() => applied).toEqual([candidate.id,'fixture.calendar']);
  await pluginButton.click();
  await expect(all).toBeEnabled();
  expect(applied).toEqual([candidate.id,'fixture.calendar']);
  await sidebar.getByRole('button',{name:'Weather'}).click();
  const failedPlugin = page.getByRole('article',{name:'Weather',exact:true});
  await expect(failedPlugin.getByRole('button',{name:'Plugin status details',exact:true}).last()).toHaveAccessibleDescription('Fixture update was refused');
  await page.getByRole('button',{name:'Close Plugin: Weather',exact:true}).click();
  await pluginButton.click();
  await page.unroute('**/api/plugins', apply);
  await page.unroute('**/api/plugin-screens', screens);
  await page.unroute('**/api/plugins', installed);
  await refresh();
  await expect(pluginBell).toHaveAttribute('aria-description', 'Notifications: none');
  await page.getByRole('button', {name:'Settings',exact:true}).click();
  for (const name of ['Updates', 'About']) check(await page.getByRole('button',{name,exact:true}).count() === 0, 'Browser exposes Desktop-only category');
  check(await page.getByTestId('cli-integration').count() === 0, 'Browser exposes Desktop CLI integration');
  check(await page.getByRole('button',{name:'Open log folder',exact:true}).count() === 0, 'Browser exposes Desktop logs');
  await closeSettingsDialog(page);
  await pluginButton.click();
  await morePlugins.click();
  await expect(page.getByRole('menuitem',{name:'Add from GitHub…'})).toBeVisible();
  await expect(page.getByRole('menuitem',{name:'Open plugin folder',exact:true})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await pluginButton.click();
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  await page.getByRole('button',{name:'Saving & recovery',exact:true}).click();
  check(await page.getByRole('button',{name:'Recovery records details',exact:true}).isVisible() && !await page.getByTestId('app-version').count(), 'Browser settings mixed recovery with Desktop-only information');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', {name:'User info',exact:true})).toHaveCount(0);
  const serviceButton = page.getByRole('button', {name:/^Background service — /});
  const serviceCard = page.getByRole('dialog', {name:'Background service', exact:true});
  await page.route('**/api/host-capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response,json:{...await response.json(),identity:{runAs:'Fixture account'}}});
  });
  await page.reload();
  await expect(serviceButton).toHaveAccessibleName('Background service — Connected');
  await serviceButton.click();
  await expect(serviceCard.getByRole('status')).toHaveText('Connected');
  await expect(serviceCard.locator('dl').filter({hasText:'Run as'}).locator('dd')).toHaveText('Fixture account');
  await expect(serviceCard.getByRole('button')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(serviceButton).toBeFocused();
  const capture = async name => {
    if (!screenshots) return;
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map(image => image.decode().catch(() => {})));
    });
    await page.screenshot({path:`tmp/desktop-visual/${name}.png`});
  };
  if (screenshots) await page.setViewportSize({width:1440, height:1000});
  await capture('browser-before');

  await page.addInitScript(() => {
    const listeners = new Set();
    let restartCheck = null;
    const info = {version:'0.2.0', channel:'stable', updatesSupported:true, update:{phase:'idle'}};
    const calls = [];
    window.__desktop = {restart: () => restartCheck(), connected:true, calls, info, push(state) { info.update = state; for (const listener of listeners) listener(state); }};
    window.__cli = {state:{status:'off'}, calls:[], pending:false, fail:false};
    window.litzioDesktop = {
      web: {subscribe:()=>()=>{}, run:async()=>{}},
      startup: async () => ({changes:{automatic:false, version:info.version, markdown:'### 그 밖의 수정',
        url:'https://github.com/litzio/litzio/releases/tag/v'+info.version}}),
      reportPendingWork: pending => { window.__desktop.pendingWork = pending; },
      onReopen: listener => { window.__desktop.reopen = listener; },
      hostConnection: async () => {
        if (!sessionStorage.getItem("tested-offline-start")) {
          sessionStorage.setItem("tested-offline-start", "1");
          return {kind:"blocked", problem:"EBUSY: unlink daemon.lock"};
        }
        return {url: location.origin, productVersion: info.version, desktopVersion: info.version};
      },
      daemonInfo: async () => ({state: window.__desktop.connected ? 'running' : 'unreachable', url:'http://127.0.0.1:25887', launcher:'cli-start', productVersion:'0.2.0', protocolVersion:'1', pid:1234, startedAt:'2026-11-04T00:00:00Z', daemonHome:'C:/temporary/daemon/beta', executable:'C:/Litzio/Litzio.exe', roots:[], nonLoopback:false}),
      checkDaemon: async () => { if (!window.__desktop.connected) throw Error('Disconnected'); },
      daemonRestartTarget: async () => window.__desktop.probe,
      reconnectDaemon: async instance => {
        calls.push(['reconnect', instance]);
        if (window.__desktop.retry) return window.__desktop.retry;
        if (window.__desktop.failure) throw Error(window.__desktop.failure);
        window.__desktop.connected = true;
        return {url:location.origin, instanceId:'fixture-instance', productVersion:info.version, desktopVersion:info.version};
      },
      stopDaemon: async () => { calls.push(['daemon-stop']); window.__desktop.connected = false; return true; },
      openInBrowser: async () => { calls.push(['browser']); },
      setTheme: async theme => theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches),
      setWindowBackground: async (color, overlay) => { window.__desktop.appearance = { color, overlay }; },
      info: async () => ({...info}),
      cliIntegration: async () => ({...window.__cli.state}),
      setCliIntegration: async enabled => {
        const cli = window.__cli;
        cli.calls.push(enabled);
        if (cli.pending) await new Promise(resolve => cli.finish = resolve);
        if (cli.fail) { cli.state = {status:'broken'}; throw Error('Injected CLI registration failure'); }
        return cli.state = {status:enabled ? 'installed' : 'off'};
      },
      launchAtLogin: async () => info.login ?? 'off',
      setLaunchAtLogin: async mode => info.login = mode,
      setChannel: async (channel) => { calls.push(['channel', channel]); info.channel = channel; return {...info}; },
      checkForUpdates: async () => { calls.push(['check']); },
      downloadUpdate: async () => { calls.push(['download']); },
      // The Desktop app asks the Editor's registered check before it restarts.
      installUpdate: async () => {
        const answer = await window.__desktop.refusal ?? (restartCheck ? restartCheck() : {ok:false, reason:'no restart check'});
        calls.push(['install', answer]);
        return answer;
      },
      openReleaseNotes: async (version) => { calls.push(['notes', version ?? null]); },
      openLogFolder: async (...args) => {
        calls.push(['logs', ...args]);
        await new Promise(resolve => window.__desktop.finishLogs = resolve);
        if (window.__desktop.failLogs) throw Error('OS failed');
      },
      openPluginFolder: async (...args) => {
        calls.push(['plugin-folder', ...args]);
        if (!window.__desktop.pluginFolderRetried) {
          window.__desktop.pluginFolderRetried = true;
          throw Error('OS failed');
        }
      },
      onUpdateState(listener) { listeners.add(listener); return () => listeners.delete(listener); },
      onRestartCheck(check) { restartCheck = check; return () => { if (restartCheck === check) restartCheck = null; }; },
    };
  });
  await page.unrouteAll();
  const protocolVersion = await page.evaluate(async () => (await import('/shared/daemon-version.ts')).DAEMON_PROTOCOL);
  await page.route("**/daemon/health", route => route.fulfill({json:{protocolVersion, productVersion:"0.2.0"}}));
  await page.reload();
  const connectionNotice = page.getByTestId('daemon-disconnected');
  const recovery = page.getByRole('dialog', {name:'Cannot open or save documents'});
  const retry = recovery.getByRole('button', {name:'Retry',exact:true});
  const troubleshoot = connectionNotice.getByRole('button', {name:'Troubleshoot…'});
  await expect(retry).toBeFocused();
  await expect(recovery.getByText('Cleanup failed')).toBeVisible();
  await expect(connectionNotice).toHaveCount(0);
  await recovery.getByText('Details', {exact:true}).click();
  const openLogs = recovery.getByRole('button', {name:'Open log folder'});
  await openLogs.click();
  await expect(openLogs).toBeDisabled();
  await expectSteadyLayout(recovery, () => page.evaluate(() => { window.__desktop.failLogs = true; window.__desktop.finishLogs(); }));
  await expect(openLogs).toHaveAccessibleDescription('Could not open the log folder.');
  await page.evaluate(() => { window.__desktop.failLogs = false; });
  await expect(openLogs).toBeEnabled();
  await recovery.getByText('Details', {exact:true}).click();
  const bounds = await recovery.boundingBox();
  await page.evaluate(() => {
    window.__desktop.retry = new Promise(resolve => window.__desktop.finishRetry = resolve);
  });
  await retry.click();
  await expect(recovery.getByText('Removing…')).toBeVisible();
  await expect(retry).toBeDisabled();
  expect(await recovery.boundingBox()).toEqual(bounds);
  await page.evaluate(() => {
    window.__desktop.finishRetry({kind:'unconfirmed', problem:'Daemon records changed during recovery.'});
    delete window.__desktop.retry;
  });
  await expect(recovery.getByRole('button', {name:'Check again'})).toBeEnabled();
  await expect(connectionNotice).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(recovery).toHaveCount(0);
  await expect(troubleshoot).toBeVisible();
  await expect(serviceButton).toHaveAccessibleName('Background service — Unreachable');
  await expect(serviceButton.locator('.activity-bar-status')).toHaveAttribute('data-tone','error');
  await page.getByRole("listitem").filter({has:page.getByTestId("daemon-disconnected")}).getByRole("button", {name:"Dismiss notification"}).click();
  // A failed card reconnect waits for the restart decision and opens the dialog directly.
  await page.evaluate(() => {
    window.__desktop.failure = 'fetch failed';
    window.__desktop.probe = new Promise(resolve => window.__desktop.finishProbe = resolve);
  });
  await serviceButton.hover();
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText('Background service — Unreachable');
  await serviceButton.press("Enter");
  await serviceCard.getByRole("button", {name:"Reconnect",exact:true}).click();
  await expect(serviceCard).toHaveCount(0);
  await expect(serviceButton).toHaveAccessibleName('Background service — Connecting');
  await expect(recovery).toHaveCount(0);
  await page.evaluate(() => window.__desktop.finishProbe("fixture-instance"));
  await expect(recovery.getByRole('button',{name:'Close',exact:true})).toBeFocused();
  const force = recovery.getByRole('button', {name:'Force restart',exact:true});
  await force.click();
  const confirmRestart = page.getByRole('dialog',{name:'Force restart the background service?'});
  await expect(confirmRestart.getByRole('button',{name:'Cancel'})).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(confirmRestart).toHaveCount(0);
  await expect(force).toBeFocused();
  await page.evaluate(() => { window.__desktop.failure = null; delete window.__desktop.probe; });
  expect(await page.evaluate(() => ({
    pending: window.__desktop.pendingWork,
    restart: window.__desktop.restart().ok,
    prevented: !window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
  }))).toEqual({pending:false, restart:true, prevented:false});
  await page.evaluate(() => window.__desktop.reopen());
  await ready();
  await expect(recovery).toHaveCount(0);
  expect(await page.evaluate(() => window.__desktop.calls.filter(([name]) => name === "reconnect").length)).toBe(3);
  await page.waitForFunction(() => window.__desktop.pendingWork === false);
  // The connection is watched while the card is closed, and the card itself can restore it.
  await page.evaluate(() => { window.__desktop.connected = false; });
  await expect(serviceButton).toHaveAccessibleName('Background service — Unreachable', {timeout:12000});
  await expect(serviceCard).toHaveCount(0);
  await serviceButton.click();
  await capture('service-card-disconnected');
  await serviceCard.getByRole("button", {name:"Reconnect",exact:true}).click();
  await expect(serviceCard.getByRole('status')).toHaveText('Connected');
  await expect(serviceCard).toBeFocused();
  await expect(serviceButton).toHaveAccessibleName('Background service — Connected');
  await page.keyboard.press('Escape');
  await expect(serviceButton).toBeFocused();
  await pluginButton.click();
  await morePlugins.press('ArrowDown');
  await expect(page.getByRole('menuitem',{name:'Manage sources',exact:true})).toBeFocused();
  const pluginFolder = page.getByRole('menuitem',{name:'Open plugin folder',exact:true});
  await expect(pluginFolder).toBeVisible();
  await page.keyboard.press('End');
  await expect(pluginFolder).toBeFocused();
  await expect(page.getByText('Opens the folder for plugin sources. Plugin folders stay here after removal from the list.',{exact:true})).toBeVisible();
  await pluginFolder.press('Enter');
  const pluginFolderError = page.getByText('Could not open the plugin folder.',{exact:true});
  await expect(pluginFolderError).toBeVisible();
  await morePlugins.click();
  await pluginFolder.click();
  await expect(pluginFolderError).toHaveCount(0);
  check(await page.evaluate(() => JSON.stringify(window.__desktop.calls.filter(([name]) => name === 'plugin-folder')) === '[["plugin-folder"],["plugin-folder"]]'), 'Plugin folder should use the Desktop action without a path');
  await pluginButton.click();
  await expect(page.locator('#panel-plugins')).toHaveCount(0);
  // Desktop Ctrl+W must blur the edited field before the Plugins panel unmounts.
  const weather = { id: candidate.id, name: candidate.name, enabled: false, running: false,
    settingsSchema: { properties: { serverUrl: { type: 'string', title: 'Service URL' } } },
    settings: { serverUrl: 'https://old.example.test' } };
  const pluginSettings = route => {
    const body = route.request().postDataJSON();
    if (body?.action === 'settings' && body.id === weather.id) weather.settings = body.settings;
    else if (route.request().method() !== 'GET') return route.fallback();
    return route.fulfill({json:{plugins:[weather], receipt:{outcome:'success'}}});
  };
  await page.route('**/api/plugins', pluginSettings);
  const pluginsButton = page.getByTestId('activity-bar').getByRole('button',{name:'Plugins',exact:true});
  await pluginsButton.click();
  await sidebar.getByRole('button',{name:'Weather'}).click();
  const serviceUrl = page.getByRole('textbox',{name:'Service URL',exact:true});
  await expect(serviceUrl).toHaveValue('https://old.example.test');
  await serviceUrl.fill('https://new.example.test');
  await expect(serviceUrl).toBeFocused();
  await page.keyboard.press('Control+w');
  await expect(page.locator('#panel-plugins')).toHaveCount(0);
  await expect.poll(() => weather.settings.serverUrl).toBe('https://new.example.test');
  await sidebar.getByRole('button',{name:'Weather'}).click();
  await expect(serviceUrl).toHaveValue('https://new.example.test');
  await page.getByRole('button',{name:'Close Plugin: Weather',exact:true}).click();
  await page.getByRole('button',{name:'Expand Explorer'}).click();
  await page.unroute('**/api/plugins', pluginSettings);
  // Shared production controls; only the native boundary is a bridge stand-in.
  await serviceButton.click();
  await serviceCard.getByRole('button', {name:'Open in browser',exact:true}).click();
  await expect(serviceCard).toHaveCount(0);
  check(await page.evaluate(() => window.__desktop.calls.some(call => call[0] === 'browser')), 'Open in browser did not call the Desktop opener');
  for (const width of screenshots ? [1440,640] : [640]) {
    await page.setViewportSize({width,height:1000});
    // A window lower than the card keeps all of it on screen and scrolls inside.
    for (const height of [260, 1000]) {
      await page.setViewportSize({width,height});
      await serviceButton.click();
      const box = await serviceCard.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0); expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width); expect(box.y + box.height).toBeLessThanOrEqual(height);
      await serviceCard.getByRole('button', {name:'Stop background service',exact:true}).scrollIntoViewIfNeeded();
      await expect(serviceCard).not.toContainText('Run as');
      await page.keyboard.press('Escape');
      await expect(serviceCard).toHaveCount(0);
    }
    await page.getByRole('button', {name:'Settings',exact:true}).click();
    await page.getByRole('button', {name:'About',exact:true}).click();
    await page.getByText('Running', {exact:true}).waitFor();
    check(await page.getByText('http://127.0.0.1:25887', {exact:true}).isVisible(), 'Daemon address missing');
    // #3016: every fact is named in words; the fields of the Host answer stay off the screen.
    const serviceDetails = page.getByTestId('settings-dialog').locator('details').filter({hasText:'Process ID (PID)'});
    await serviceDetails.locator('summary').click();
    await expect(serviceDetails.locator('dt')).toHaveText(['Protocol version','Process ID (PID)','Start time','Accessible folders','Direct access from other devices','Data folder','Executable']);
    await expect(serviceDetails.locator('dd').nth(3)).toHaveText('Unrestricted');
    await expect(serviceDetails.locator('dd').nth(4)).toHaveText('Not allowed');
    expect(await serviceDetails.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await serviceDetails.locator('summary').click();
    const login = page.getByRole('combobox',{name:'Start automatically with Windows'});
    await expect(login).toHaveValue('off');
    for (const mode of ['tray','window','off']) {
      await login.selectOption(mode);
      await expect(login).toHaveValue(mode);
    }
    await capture(`daemon-status-${width}`);
    if(screenshots && width === 1440) {
      // Deterministic settings read fixtures for visual review; no provider invocation.
      await page.route('**/api/assistant/settings*', route=>route.fulfill({json:{provider:'codex',model:'gpt-6.1-sol',reasoningEffort:'medium',permissionMode:'opened-folders',responseLanguage:'ko'}}));
      await page.route('**/api/assistant/environment*', route=>route.fulfill({json:{cwd:'C:/Litzio/assistant',instructions:'C:/Litzio/assistant/AGENTS.md',skills:[]}}));
      await page.route('**/api/assistant/models*', route=>route.fulfill({json:{provider:'codex',updatedAt:1793590000000,models:[{id:'sol',model:'gpt-6.1-sol',displayName:'GPT Sol',description:'',defaultReasoningEffort:'medium',supportedReasoningEfforts:[{reasoningEffort:'medium',description:''}]}]}}));
      await page.route('**/api/assistant/diagnostics*', route=>route.fulfill({json:{provider:'codex',connected:true,account:{type:'chatgpt'},checkedAt:1793590000000}}));
      const screen = page.getByTestId('settings-dialog');
      for(const [captureWidth,theme] of [[1440,'light'],[1440,'dark'],[640,'light']]) {
        await page.setViewportSize({width:captureWidth,height:1100});
        await screen.locator('.settings-navigation nav button').first().click();
        await page.getByTestId('ui-language').selectOption('ko');
        await page.getByTestId('theme').selectOption(theme);
        for(const [index,category] of [[0,'appearance'],[1,'highlights'],[2,'recovery'],[4,'assistant'],[6,'about']]) {
          await screen.locator('.settings-navigation nav button').nth(index).click();
          if(category === 'appearance') check(await screen.getByText('이 기기에 기억하며 문서에는 저장하지 않습니다.',{exact:true}).count() === 0, 'Appearance guidance is still always visible');
          if(category === 'assistant') await page.waitForFunction(()=>!!document.querySelector('.agent-settings select:not(:disabled)'));
          await screen.locator('.settings-content').evaluate(n=>n.scrollTop=0);
          await page.evaluate(()=>document.fonts.ready);
          await screen.screenshot({path:`tmp/settings-parts-1685/after-settings-${category}-${captureWidth}-${theme}.png`});
          if(category === 'about' && captureWidth === 1440) await page.screenshot({path:`tmp/settings-parts-1685/settings-with-panels-1440-${theme}.png`,mask:[page.locator('.activity-bar-status'),page.locator('.document-location'),page.locator('.sidebar-folder-header')]});
        }
      }
      await page.setViewportSize({width:1440,height:1000});
      await screen.locator('.settings-navigation nav button').first().click();
      await page.getByTestId('ui-language').selectOption('en');
      await page.getByTestId('theme').selectOption('light');
      await screen.getByRole('button',{name:'About',exact:true}).click();
    }

    await page.keyboard.press('Escape');
    await page.getByTestId('settings-dialog').waitFor({state:'detached'});
  }
  // Dismissing the card lasts through an interruption of the same screen connection.
  updates = [{ ...candidate, contentId: 'reconnect' }];
  await page.route('**/api/plugin-screens', screens);
  await refresh();
  await expect(pluginBell).toHaveAttribute('aria-description', 'Notifications: Information, 1');
  await pluginBell.click();
  await page.getByRole('listitem').filter({hasText:'Update available: Weather 2.0'}).getByRole('button', {name:'Dismiss notification'}).click();
  await expect(pluginBell).toHaveAttribute('aria-description', 'Notifications: none');
  await serviceButton.click();
  await serviceCard.getByRole('button', {name:'Stop background service',exact:true}).click();
  await page.getByTestId('daemon-disconnected').waitFor();
  if (screenshots) { await page.setViewportSize({width:1440,height:1000}); await capture('daemon-disconnected-1440'); await page.setViewportSize({width:640,height:1000}); }
  await capture('daemon-disconnected-640');
  const raw = "Error invoking remote method 'desktop:host-connection': Error: Recorded daemon (pid 1234) is not responding or incompatible: fetch failed";
  await page.evaluate(raw => { window.__desktop.failure = raw; }, raw);
  await expect(recovery).toHaveCount(0);
  await troubleshoot.click();
  await retry.click();
  await recovery.getByText('Could not connect to the background service. Try again shortly. If the problem persists, restart your PC.', {exact:true}).waitFor();
  await expect(recovery.locator('.daemon-recovery-steps')).toHaveCount(0);
  await expect(recovery.getByText(/pid 1234/)).toBeHidden();
  await recovery.getByText('Details', {exact:true}).click();
  await expect(recovery.getByText(raw.split("': ")[1], {exact:true})).toBeVisible();
  await expect(recovery).not.toContainText('Error invoking remote method');
  await recovery.getByText('Details', {exact:true}).click();
  await page.evaluate(() => { window.__desktop.failure = null; });
  const reconnectedScreens = page.waitForResponse('**/api/plugin-screens');
  await retry.click();
  await expect(recovery).toHaveCount(0);
  await page.getByTestId('daemon-disconnected').waitFor({state:'detached'});
  await reconnectedScreens;
  await expect(pluginBell).toHaveAttribute('aria-description', 'Notifications: none');
  await page.unroute('**/api/plugin-screens', screens);
  check(await page.evaluate(() => window.__desktop.calls.some(call => call[0] === 'reconnect')), 'Reconnect did not use the bridge');
  await page.evaluate(() => { window.__desktop.calls.length = 0; });
  await page.setViewportSize({width:1440,height:1000});
  // Browser bridge coverage: resolved roles, explicit Light/Dark changes and geometry only.
  // Real Window Controls Overlay/native window behavior is checked in packaged CI/manual review.
  for (const theme of ['light', 'dark']) {
    await page.getByRole('button', {name:'Settings', exact:true}).click();
    await page.getByTestId('theme').selectOption(theme);
    await page.waitForFunction(() => {
      const style = getComputedStyle(document.documentElement), actual = window.__desktop.appearance;
      return actual?.color === style.getPropertyValue('--id-color-canvas').trim() &&
        actual.overlay.color === style.getPropertyValue('--id-color-surface-subtle').trim() &&
        actual.overlay.symbolColor === style.getPropertyValue('--id-color-text').trim();
    });
    await page.keyboard.press('Escape');
    await page.getByTestId('settings-dialog').waitFor({state:'detached'});
  }
  // Real Settings controls; only OS integration is mocked. A completed promise must update the
  // direct DOM state, with no reload/poll hiding a stale status after the busy boundary.
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  await page.getByRole('button',{name:'About',exact:true}).click();
  const logs = page.getByRole('button',{name:'Open log folder',exact:true});
  await logs.click();
  check(await logs.isDisabled(), 'Log folder button accepts repeated calls while pending');
  check(JSON.stringify(await page.evaluate(() => window.__desktop.calls.at(-1))) === '["logs"]', 'Log action passed renderer arguments');
  await page.evaluate(() => { window.__desktop.failLogs = true; window.__desktop.finishLogs(); });
  await page.getByText('Could not open the log folder.',{exact:true}).waitFor();
  await logs.click();
  await page.evaluate(() => { window.__desktop.failLogs = false; window.__desktop.finishLogs(); });
  await page.waitForFunction(() => ![...document.querySelectorAll('button')].find(n => n.textContent === 'Open log folder')?.disabled);
  check(await page.getByText('Could not open the log folder.',{exact:true}).count() === 0, 'Successful retry retains stale log error');
  const cli = page.getByTestId('cli-integration');
  await cli.getByText('Off',{exact:true}).waitFor();
  await page.evaluate(() => window.__cli.pending = true);
  await cli.getByRole('button',{name:'Turn on',exact:true}).click();
  check(await cli.getByRole('button',{name:'Turn on',exact:true}).isDisabled(), 'CLI enable remains clickable while pending');
  await page.evaluate(() => { window.__cli.pending = false; window.__cli.finish(); });
  await page.locator('[data-testid="cli-integration"][aria-busy="false"]').waitFor();
  check(await page.getByTestId('cli-status').innerText() === 'On', 'CLI did not show completed installation');
  await cli.getByRole('button',{name:'Turn off',exact:true}).click();
  await page.locator('[data-testid="cli-integration"][aria-busy="false"]').waitFor();
  check(await page.getByTestId('cli-status').innerText() === 'Off', 'CLI did not show completed removal');
  await page.evaluate(() => window.__cli.fail = true);
  await cli.getByRole('button',{name:'Turn on',exact:true}).click();
  await page.getByTestId('cli-problem').waitFor();
  await page.locator('[data-testid="cli-integration"][aria-busy="false"]').waitFor();
  check(await page.getByTestId('cli-status').innerText() === 'Broken path', 'Partial failure did not expose repair');
  check(await cli.getByRole('button',{name:'Turn off',exact:true}).isEnabled(), 'Broken integration cannot be disabled');
  await page.evaluate(() => window.__cli.fail = false);
  await cli.getByRole('button',{name:'Repair',exact:true}).click();
  await page.locator('[data-testid="cli-integration"][aria-busy="false"]').waitFor();
  check(await page.getByTestId('cli-status').innerText() === 'On', 'Repair did not complete');
  await page.keyboard.press('Escape');
  await page.getByTestId('settings-dialog').waitFor({state:'detached'});
  await page.evaluate(() => window.__cli.state = {status:'off',conflict:'C:\\Another CLI\\litzio.cmd'});
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  await page.getByRole('button',{name:'About',exact:true}).click();
  await page.getByTestId('settings-dialog').getByRole('alert').filter({ hasText: /Another command or file conflicts/ }).waitFor();
  check(await cli.getByRole('button',{name:'Turn on',exact:true}).isDisabled(), 'Foreign command can be overwritten');
  await page.evaluate(() => window.__cli.state = {status:'off'});
  await cli.getByRole('button',{name:'Refresh status',exact:true}).click();
  await page.locator('[data-testid="cli-integration"][aria-busy="false"]').waitFor();
  check(await cli.getByRole('button',{name:'Turn on',exact:true}).isEnabled(), 'Resolved conflict cannot be retried');
  await page.keyboard.press('Escape');
  await page.getByTestId('settings-dialog').waitFor({state:'detached'});
  const originalViewport = page.viewportSize();
  const origin = page.url().split('/').slice(0, 3).join('/');
  const defaultPath = (await (await page.request.get(`${origin}/api/document`, { headers: { Connection: "close" } })).json()).path;
  const sep = defaultPath.includes('\\') ? '\\' : '/';
  const root = defaultPath.split(sep).slice(0, -4);
  const longName = '긴파일이름' + 'unbrokendocumentname'.repeat(7) + '.md';
  await openPath(page, [...root, 'tmp', 'open-files', longName].join(sep));
  await page.getByRole('dialog').waitFor({state:'detached'});
  const captionFailures = [];
  const separatorGeometry = [];
  // #635: inspect the painted bottom-border spans, independent of which wrapper owns them.
  // This is representative geometry in Chrome, not a native Windows visual acceptance check.
  // #552/#635: keep docking boundaries and caption exclusion; full scope crosses themes/reservations.
  for (const width of [1440, 1424, 1423, 640]) {
    await page.setViewportSize({width, height:900});
    for (const theme of (fullLayout ? ['light', 'dark'] : ['light'])) {
      await page.getByRole('button', {name:'Settings', exact:true}).click();
      await page.getByTestId('theme').selectOption(theme);
      await page.keyboard.press('Escape');
      await page.getByTestId('settings-dialog').waitFor({state:'detached'});
      for (const reserved of (fullLayout ? [0, 138] : [138])) {
        await page.evaluate(value => document.documentElement.style.setProperty('--window-controls-width', `${value}px`), reserved);
        for (const panelOpen of (fullLayout || width === 640 ? [false, true] : [false])) {
          const toggle = page.getByRole('button', {name:'Outline', exact:true});
          if (await toggle.getAttribute('aria-pressed') !== String(panelOpen)) await toggle.click();

          for (const collapsed of [false, true]) {
            await waitForExplorerLayout(page);
            const sidebar = page.getByRole('button', {name:collapsed ? 'Collapse Explorer' : 'Expand Explorer', exact:true});
            if (await sidebar.isVisible()) await sidebar.click();
            // Wait for the measured header height used by overlay placement, not a fixed delay.
            await page.waitForFunction(() => {
              const shell = document.querySelector('.app-shell');
              return parseFloat(shell.style.getPropertyValue('--app-header-height')) === document.querySelector('.app-titlebar').offsetHeight + document.querySelector('.app-header').offsetHeight;
            });
            // Measure the Activity bar Settings action in both Explorer states, independent of other bar entries.
            const geometry = await page.getByTestId('activity-bar').getByRole('button', {name:'Settings', exact:true}).evaluate((settings, reserved) => {
              const header = document.querySelector('.app-titlebar').getBoundingClientRect();
              const bar = document.querySelector('.top-bar').getBoundingClientRect();
              const tabs = document.querySelector('.document-tab-row').getBoundingClientRect();
              const lines = [...document.querySelectorAll('.app-titlebar, .app-titlebar *')].flatMap(node => {
                const r = node.getBoundingClientRect(), style = getComputedStyle(node), thickness = parseFloat(style.borderBottomWidth);
                return thickness && style.borderBottomStyle === 'solid' && r.bottom >= bar.bottom && r.bottom <= tabs.top
                  ? [{left:r.left, right:r.right, bottom:r.bottom, thickness, color:style.borderBottomColor}] : [];
              });
              const borderColor = getComputedStyle(document.querySelector('.document-tab-row')).borderBottomColor;
              const continuous = Array.from({length:Math.ceil(header.width)}, (_, i) => header.left + i + 0.5)
                .filter(x => x < header.right).every(x => lines.filter(line => line.left <= x && line.right > x && line.bottom === tabs.top && line.thickness === 1 && line.color === borderColor).length === 1);
              const blocked = [...document.querySelectorAll('.app-titlebar button, .top-bar button, .document-tab-row button, .activity-bar button, .document-panel-header button')].filter(node => {
                const r = node.getBoundingClientRect();
                // Preserve the former follow-up's checks even for hidden header controls.
                const checked = r.width || node.matches('.top-bar button, .document-tab-row button');
                return checked && (r.right > innerWidth || (r.top < 40 && r.right > innerWidth - reserved) || getComputedStyle(node).getPropertyValue('app-region') !== 'no-drag');
              }).map(node => node.getAttribute('aria-label') || node.textContent);
              const panel = document.querySelector('.document-panel--overlay:not([hidden])');
              const usableWidth = document.querySelector('.top-bar').getBoundingClientRect().width;
              const brand = document.querySelector('.app-brand');
              const sidebar = document.querySelector('.sidebar > .panel-header').getBoundingClientRect();
              const docked = document.querySelector('.document-panel:not([hidden]):not(.document-panel--overlay) .document-panel-navigation')?.getBoundingClientRect();
              const collapsed = document.querySelector('.sidebar').classList.contains('sidebar--collapsed');
              // The Activity bar's first icon sits centered in the PanelHeader / document tab-row band in both states.
              const icon = document.querySelector('.activity-bar [data-activity-id="explorer"] .activity-bar-icon').getBoundingClientRect();
              const iconCentered = Math.abs(icon.top + icon.height / 2 - (tabs.top + tabs.bottom) / 2) <= 0.5;
              const aligned = iconCentered && (collapsed || sidebar.top === tabs.top && (!docked || sidebar.height === docked.height)) && (!docked || docked.top === tabs.top);
              const branded = brand.querySelector('img').complete && !!brand.querySelector('span') ===
                (!document.querySelector('.sidebar--collapsed') && !document.querySelector('.app-shell--navigation-overlay'));
              const settingsBox = settings.getBoundingClientRect();
              const rail = document.querySelector('.activity-bar').getBoundingClientRect();
              const modeBox = document.querySelector('.activity-bar [data-activity-id="theme"]').getBoundingClientRect();
              const footerAligned = settingsBox.bottom <= modeBox.top && settingsBox.x === modeBox.x;
              const settingsBounded = footerAligned && settingsBox.left >= rail.left && settingsBox.right <= rail.right && modeBox.right <= rail.right && modeBox.bottom <= innerHeight;
              return {settingsTop:settingsBox.top, settingsBounded, aligned, branded, continuous, singleLine:lines.every(line => line.bottom === tabs.top && line.thickness === 1), lines, blocked,
                rowHeight:header.height, usableWidth, barBottom:bar.bottom, tabsTop:tabs.top, headerBottom:document.querySelector('.app-header').getBoundingClientRect().bottom,
                overlayTop:panel?.getBoundingClientRect().top, drag:getComputedStyle(document.querySelector('.top-bar')).getPropertyValue('app-region')};
            }, reserved);
            check(geometry.settingsBounded, 'Settings/theme controls must align without overlap and remain inside the Activity bar');
            if (collapsed && [1440,640].includes(width) && reserved === 138 && !panelOpen) {
              const settings = page.getByTestId('activity-bar').getByRole('button',{name:'Settings',exact:true});
              await settings.click();
              await page.getByTestId('settings-dialog').locator('[data-slot="dialog-close"]').waitFor();
              check(await page.getByRole('button',{name:'Updates',exact:true}).isVisible(), 'Rail opened different Desktop Settings');
              if (theme === 'light') await closeSettingsDialog(page);
              else await page.keyboard.press('Escape');
              await page.getByTestId('settings-dialog').waitFor({state:'detached'});
              await expect(settings).toBeFocused();
            }
            separatorGeometry.push({width, theme, reserved, panelOpen, collapsed, ...geometry});
            if (!geometry.aligned || !geometry.branded || !geometry.continuous || !geometry.singleLine || geometry.blocked.length || geometry.tabsTop - geometry.barBottom > 1 || geometry.drag !== 'drag' ||
                (geometry.rowHeight !== 40) ||
                (geometry.overlayTop !== undefined && geometry.overlayTop !== geometry.headerBottom))
              captionFailures.push({width, theme, reserved, panelOpen, collapsed, ...geometry});
            if ([1440, 640].includes(width))
              await capture(`titlebar-${theme}-${width}-${reserved}-${panelOpen}-${collapsed}`);
          }
          await page.getByRole('button', {name:'Expand Explorer', exact:true}).click();
        }
      }
    }
  }
  check(captionFailures.length === 0, `TopBar separator/geometry: ${JSON.stringify(captionFailures)}`);
  // Inspect modal backdrop boundaries and the direct header exclusion used by non-modal menus.
  const inspectOverlay = async (popup, label) => {
    await popup.waitFor();
    const regions = await popup.evaluate(node => {
      const portal = node.closest('[data-base-ui-portal]');
      const header = document.querySelector('.top-bar').getBoundingClientRect();
      const backdrop = document.elementFromPoint(header.left + 2, header.top + 2);
      return {popup:getComputedStyle(node).getPropertyValue('app-region'),
        positioner:getComputedStyle(node.parentElement).getPropertyValue('app-region'),
        backdrop:getComputedStyle(backdrop).getPropertyValue('app-region'),
        outsideHeader:!node.closest('.top-bar'), backdropCoversHeader:!!portal?.contains(backdrop),
        headersExcluded:[...document.querySelectorAll('.app-titlebar, .top-bar')].every(header => getComputedStyle(header).getPropertyValue('app-region') === 'no-drag')};
    });
    if (regions.popup !== 'no-drag' || regions.backdrop !== 'no-drag' || !regions.outsideHeader ||
        (label === 'menu' ? regions.positioner !== 'no-drag' || !regions.headersExcluded : !regions.backdropCoversHeader)) captionFailures.push({label, ...regions});
  };
  for (const width of [1440, 640]) {
    await page.setViewportSize({width, height:720});
    // Stand-in for native CSS caption geometry in the browser.
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--window-controls-width', '138px');
      document.documentElement.style.setProperty('--window-controls-height', '39px');
    });
    await page.getByRole('button', {name:'Settings', exact:true}).click();
    const settingsScreen = page.getByTestId('settings-dialog');
    await settingsScreen.waitFor();
    const settingsBounds = await settingsScreen.boundingBox();
    check(settingsBounds.y > 39 && settingsBounds.y + settingsBounds.height < 720, 'Settings overlaps the native caption or leaves the viewport');
    check(await page.locator('.app-titlebar').isVisible() && await page.locator('.document-tab-row').isVisible(), 'Settings changed the workbench title or tab row');
    check(await settingsScreen.evaluate(node => getComputedStyle(node).getPropertyValue('app-region') === 'no-drag'), 'Settings content must not drag the window');
    await page.keyboard.press('Escape');
    await settingsScreen.waitFor({state:'detached'});
    // A short 640px window retains the single title row and reachable portal search (#695).
    await page.setViewportSize({width, height:480});
    await page.keyboard.press('Control+Slash');
    const center = page.getByRole('dialog', {name:'Command center', exact:true});
    await inspectOverlay(center, 'command-center');
    const search = center.getByRole('combobox');
    if (width === 640) {
      const placement = await search.evaluate(node => {
        const title = document.querySelector('.app-titlebar').getBoundingClientRect(), r = node.getBoundingClientRect();
        return {titleHeight:title.height, belowTitle:r.top>=title.bottom,
          reachable:node.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};
      });
      check(placement.titleHeight === 40 && placement.belowTitle && placement.reachable,
        'Narrow-window portal search must remain reachable below the fixed title row');
    }
    await search.click(); await search.fill('> settings');
    check(await search.inputValue() === '> settings', 'Portal search did not accept pointer focus and typing');
    const headerCorner = await page.locator('.top-bar').boundingBox();
    await page.mouse.click(headerCorner.x + 2, headerCorner.y + 2);
    await center.waitFor({state:'detached'});
    await page.getByRole('button', {name:'File actions', exact:true}).click();
    await inspectOverlay(page.getByRole('menu'), 'menu');
    await page.mouse.click(headerCorner.x + 2, headerCorner.y + 2);
    await page.getByRole('menu').waitFor({state:'hidden'});
    check(await page.locator('.top-bar').evaluate(node => getComputedStyle(node).getPropertyValue('app-region')) === 'drag',
      'Closing the menu must restore the header drag region');
  }
  check(captionFailures.length === 0, `Native caption/portal boundaries: ${JSON.stringify(captionFailures)}`);
  await page.getByRole('button', {name:`Close ${longName}`, exact:true}).click();
  await page.evaluate(() => {
    document.documentElement.style.removeProperty('--window-controls-width');
    document.documentElement.style.removeProperty('--window-controls-height');
  });
  await page.setViewportSize(originalViewport);
  await capture('desktop-after');
  const file = [...defaultPath.split(sep).slice(0, -4), 'tmp', 'desktop-updates', 'updates.md'].join(sep);
  await openPath(page, file);
  await page.getByRole('dialog').waitFor({state:'detached'});

  const calls = () => page.evaluate(() => window.__desktop.calls.map(call => call[0] === 'install' ? `install:${call[1].ok}` : call.join(':')));
  const push = state => page.evaluate(state => window.__desktop.push(state), state);
  const bar = page.getByTestId('activity-bar');
  const settings = bar.getByRole('button', {name:/^Settings/});
  // The tooltip names the new version and what a press does.
  const tooltipOf = async (target, text) => { const tip = page.locator('[data-slot="tooltip-content"][data-open]'); await page.mouse.move(720, 500); await target.hover(); await expect(tip).toHaveText(text); await page.mouse.move(720, 500); await expect(tip).toHaveCount(0); };
  const dialog = page.getByTestId('settings-dialog');
  const status = () => page.getByTestId('update-status').innerText();
  // Bridge callbacks schedule React work; delivery is not a rendered-state acknowledgement.
  const waitForStatus = async expected => {
    await page.waitForFunction(text => document.querySelector('[data-testid="update-status"]')?.textContent === text, expected, {timeout:5000});
    const detail = page.getByTestId('update-status');
    const status = detail.locator('..').locator('.screen-status');
    if(await detail.getAttribute('data-phase') === 'idle') check(await status.count() === 0, 'Idle update guidance must have no status dot');
    else {
      const labels = {checking:'Checking…','no-stable-release':'No Stable release','up-to-date':'Up to date',downloading:'Downloading…',downloaded:'Downloaded',installing:'Installing…',error:'Update failed'};
      check(await status.innerText() === labels[await detail.getAttribute('data-phase')], 'Update Status must be a short label separate from its explanation');
    }
  };

  // Built-in task entries precede Settings in the Activity bar; retain the real keyboard route through the bar.
  await bar.getByRole('button', {name:/^(Collapse|Expand) Explorer$/}).focus();
  await page.keyboard.press('ArrowDown');
  check(await bar.locator('[data-activity-id="assistant"]').evaluate(node => node === document.activeElement), 'ArrowDown from Explorer did not reach Assistant');
  await page.keyboard.press('ArrowDown');
  await expect(bar.getByRole('button', {name:'Plugins', exact:true})).toBeFocused();
  await page.keyboard.press('ArrowDown');
  const workflows = bar.getByRole('button', {name:'Workflows', exact:true});
  check(await workflows.evaluate(node => node === document.activeElement), 'ArrowDown from Plugins did not reach Workflows');
  for (let step = 0; step < 20 && !await settings.evaluate(node => node === document.activeElement); step++) await page.keyboard.press('ArrowDown');
  check(await settings.evaluate(node => node === document.activeElement), 'ArrowDown from Workflows did not reach Settings');
  await page.keyboard.press('Enter');
  await dialog.waitFor();
  await page.getByTestId('settings-dialog').locator('nav button[aria-current=page]').and(page.locator(':focus')).waitFor();
  await dialog.getByRole('button',{name:'Updates',exact:true}).click();
  check(await page.getByTestId('app-version').innerText() === '0.2.0', 'Updates does not show the version');
  const stable = page.getByRole('combobox', {name:'Release channel',exact:true});
  const beta = stable;
  check(await stable.inputValue() === 'stable', 'Stable is not the default channel');
  await stable.focus();
  await expectSteadyLayout(dialog, async () => {
    await push({phase:'no-stable-release'});
    await waitForStatus('No Stable release has been published yet.');
  });
  check(await status() === 'No Stable release has been published yet.', 'Stable absence is not explained');
  await expect(page.getByTestId('title-update'), 'Stable absence offers no update').toHaveCount(0);
  check(await page.getByRole('button', {name:'Check for updates'}).isEnabled(), 'Stable absence disabled checking');
  await page.keyboard.press('ArrowDown');
  await page.waitForFunction(() => window.__desktop.calls.some(call => call[0] === 'channel'));
  await page.waitForFunction(() => document.querySelector('[data-testid="release-channel"]').value === 'beta');
  check((await beta.inputValue() === 'beta') && (await calls()).includes('channel:beta'), 'The channel change did not reach the Desktop app');
  await page.getByRole('button', {name:'Check for updates'}).click();
  await page.getByRole('button', {name:'Release notes'}).click();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  check(await settings.evaluate(node => node === document.activeElement), 'Closing Settings did not return focus to Settings');

  // A first download shows only in Updates, and Settings always opens on Appearance.
  const bell = page.locator('.shell-notifications .notification-center > button');
  const update = page.getByTestId('title-update');
  const offer = {version:'0.3.0-beta.1', prerelease:true}, progress = {percent:42.5, transferred:425, total:1000};
  const failure = {phase:'error', message:'The connection was lost.', during:'download', update:offer};
  const updatesEntry = dialog.getByRole('button',{name:'Updates',exact:true});
  await push({phase:'downloading', ...offer, ...progress});
  await settings.click(); await dialog.waitFor();
  await expect(dialog.getByRole('button',{name:'Appearance & language',exact:true})).toHaveAttribute('aria-current', 'page');
  await updatesEntry.click();
  await waitForStatus('Downloading Litzio 0.3.0-beta.1… 42%');
  await expect(page.getByRole('progressbar', {name:'Update download'})).toHaveAttribute('value', '42.5');
  await expect(beta, 'The channel cannot change during a download').toBeDisabled();
  await expect(update).toHaveCount(0);

  // A failed download offers its reason and another try; the same button stays through the next check and download.
  await expectSteadyLayout(dialog, async () => {
    await push(failure);
    await waitForStatus('Could not download the update: The connection was lost.');
  });
  await page.keyboard.press('Escape'); await dialog.waitFor({state:'detached'});
  await tooltipOf(update, 'New version 0.3.0-beta.1 · Could not be downloaded');
  const failedButton = await update.elementHandle();
  for (const state of [{phase:'checking', update:offer}, {phase:'downloading', ...offer, ...progress, retry:true}, {...failure, during:'check'}, failure]) {
    await push(state);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    check(await failedButton.evaluate(node => node.isConnected && node.textContent === 'Update'), `The failed version left the title strip at ${state.phase}`);
  }
  await update.click();
  await dialog.waitFor();
  await expect(updatesEntry).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('settings-update-section')).toHaveClass(/settings-update-highlight/);
  await dialog.getByRole('button', {name:'Download update', exact:true}).click();
  await page.keyboard.press('Escape'); await dialog.waitFor({state:'detached'});
  await expect(update).toBeFocused();

  // A downloaded version waits in the title strip; looking at Updates does not dismiss it.
  await push({phase:'downloaded', ...offer});
  await tooltipOf(update, 'New version 0.3.0-beta.1 · Restarts to install');
  await expect(update).toHaveAccessibleName('Update — New version 0.3.0-beta.1 · Restarts to install');
  await settings.click(); await dialog.waitFor(); await updatesEntry.click();
  await expect(dialog.getByTestId('app-version')).toHaveText('0.2.0');
  await dialog.getByRole('button',{name:'Release notes',exact:true}).click();
  expect((await calls()).at(-1)).toBe('notes:0.3.0-beta.1');
  await page.keyboard.press('Escape'); await dialog.waitFor({state:'detached'});
  await expect(bell).toHaveAttribute('aria-description', 'Notifications: none');
  const updatePlace = () => page.evaluate(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    const button = box('[data-testid="title-update"]'), search = box('.command-center-trigger'), next = document.querySelector('[data-testid="title-update"]').nextElementSibling.getBoundingClientRect();
    const node = document.querySelector('[data-testid="title-update"]');
    return search.width >= 160 && search.right <= button.left && button.right <= next.left && next.right <= innerWidth && node.scrollWidth <= node.clientWidth;
  });
  await page.evaluate(() => document.documentElement.style.setProperty('--window-controls-width', '138px'));
  for (const width of [1440, 640]) {
    await page.setViewportSize({width, height:900});
    await waitForExplorerLayout(page);
    await expect.poll(updatePlace, `The Update button crowds the title strip at ${width}`).toBe(true);
  }
  await page.evaluate(() => document.documentElement.style.removeProperty('--window-controls-width'));
  await page.setViewportSize(originalViewport);
  await waitForExplorerLayout(page);
  await page.keyboard.press('F11');
  await expect(page.locator('.app-shell--fullscreen')).toBeVisible();
  await expect(update).toBeVisible();
  await expect(page.locator('.command-center-trigger')).toBeHidden();
  await page.keyboard.press('F11');
  await expect(page.locator('.app-shell--fullscreen')).toHaveCount(0);
  await settings.click(); await dialog.waitFor(); await updatesEntry.click();
  const restart = page.getByRole('button', {name:'Restart to update'});
  await restart.waitFor();
  if (screenshots) {
    await capture('about-downloaded-wide');
    await page.setViewportSize({width:640, height:812});
    await capture('about-downloaded-narrow');
    await page.setViewportSize({width:1440, height:1000});
  }

  // Unsaved changes ask before the restart; cancelling changes nothing. save-before-update covers saving from there.
  const review = page.getByTestId('save-before-update');
  const saveAll = review.getByRole('button', {name:'Save all and update', exact:true});
  const askToUpdate = async () => {
    await settings.click(); await dialog.waitFor();
    await dialog.getByRole('button',{name:'Updates',exact:true}).click();
    await restart.click();
    await review.waitFor();
  };
  const leaveReview = async button => {
    await review.getByRole('button',{name:button,exact:true}).click();
    await review.waitFor({state:'detached'});
    await expect(restart).toBeFocused();
    await expect(page.getByTestId('update-problem')).toHaveCount(0);
    await page.keyboard.press('Escape'); await dialog.waitFor({state:'detached'});
  };
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  const editor = page.locator('[data-document-tab][data-active=true] .document-editor');
  await page.getByText('Alpha.', {exact:true}).filter({visible:true}).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Unsaved');
  await page.getByRole('tab', {name:'technical-document.md',exact:true}).click();
  const unloadProtected = await page.evaluate(() => {
    const event = new Event('beforeunload', {cancelable:true});
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  check(unloadProtected, 'Hidden dirty tab did not protect browser unload');
  check(await page.evaluate(() => window.__desktop.pendingWork) === true, 'Hidden dirty tab was not published to native session protection');
  check(await page.evaluate(() => window.__desktop.restart().ok) === false, 'Unsaved changes did not refuse the restart check');
  await askToUpdate();
  await expect(review.getByRole('heading')).toHaveText('1 tab has unsaved changes');
  await expect(review.getByRole('listitem')).toHaveText(['updates.md']);
  await leaveReview('Cancel');
  await page.getByRole('tab', {name:'updates.md, Unsaved changes',exact:true}).click();
  check((await editor.innerText()).includes('Alpha. Unsaved'), 'Refusing the restart lost the edit');
  await page.getByRole('button', {name:'Save', exact:true}).click();
  await page.getByText('Saved', {exact:true}).filter({visible:true}).waitFor();
  const table = page.locator('[data-document-tab][data-active=true] [data-block="table"]');
  await table.hover();
  await table.getByRole('button', {name:'Table properties', exact:true}).click();
  await page.getByTestId('table-label').fill('unapplied-label');
  await page.getByRole('tab', {name:'technical-document.md',exact:true}).focus();
  await page.keyboard.press('Enter');
  check(await page.evaluate(() => window.__desktop.pendingWork) === true, 'Hidden unapplied draft was not published to native session protection');
  await askToUpdate();
  await expect(review.getByRole('listitem')).toHaveText([/^updates\.md\s*Apply or cancel the open edits in the tab\.$/]);
  await expect(saveAll).toHaveCount(0);
  await leaveReview('Close');
  await page.getByRole('tab', {name:'updates.md, Unsaved changes',exact:true}).focus();
  await page.keyboard.press('Enter');
  check(await page.getByTestId('table-label').inputValue() === 'unapplied-label', 'Refusing the restart lost the draft');
  await page.getByTestId('table-label').press('Escape');

  // The same live guard covers in-flight Save and Source, even when the applied document is clean.
  const refused = async (expected, saving = false) => {
    await settings.click(); await dialog.waitFor();
    await dialog.getByRole('button',{name:'Updates',exact:true}).click();
    const tryRestart = async () => {
      await restart.click();
      await page.getByTestId('update-problem').waitFor();
    };
    if (saving) {
      await expect(dialog.getByRole('button',{name:'Change history', exact:true})).toBeDisabled();
      await expectSteadyLayout(dialog, tryRestart);
    } else await tryRestart();
    check(expected.test(await page.getByTestId('update-problem').innerText()), 'The pending operation did not refuse the restart');
    check((await page.getByTestId('update-problem').innerText()).includes('“updates.md”'), 'The refusal does not name the working tab');
    check(await page.evaluate(() => window.__desktop.restart().ok) === false, 'The pending operation did not refuse the restart check');
    await page.keyboard.press('Escape'); await dialog.waitFor({state:'detached'});
  };
  await page.getByText('Alpha. Unsaved', {exact:true}).filter({visible:true}).click();
  await page.keyboard.press('End');
  // Prepare a paragraph edit for the restart guard. Chromium can move its DOM caret before
  // ProseMirror receives selectionchange; typing then would replace the still-selected table.
  await page.waitForFunction(() => {
    const selection = document.querySelector('[data-document-tab][data-active=true] .document-editor').editor.state.selection;
    return selection.empty && selection.$from.parent.type.name === 'paragraph' &&
      selection.$from.parent.textContent === 'Alpha. Unsaved' &&
      selection.$from.parentOffset === selection.$from.parent.content.size;
  });
  await page.keyboard.type(' Saved');
  let releaseSave;
  const saveGate = new Promise(resolve => { releaseSave = resolve; });
  const holdSave = async route => { if (route.request().method() === 'POST') await saveGate; await route.continue(); };
  await page.route('**/api/document', holdSave);
  try {
    await page.getByRole('button', {name:'Save', exact:true}).click();
    await page.locator('[data-operation="saving"]').waitFor({state:'attached'});
    await refused(/A save is in progress/, true);
    // Observe this held Save's first Saved commit, after the prior Save/draft UI settled.
    await page.evaluate(() => {
      delete window.__savedUnloadPrevented;
      const observer = new MutationObserver(() => {
        if (document.querySelector('[data-testid="status"]')?.textContent !== 'Saved') return;
        const event = new Event('beforeunload', {cancelable:true});
        window.dispatchEvent(event);
        window.__savedUnloadPrevented = event.defaultPrevented;
        observer.disconnect();
      });
      observer.observe(document.querySelector('[data-testid="status"]'), {childList:true, characterData:true, subtree:true});
    });
  } finally { releaseSave(); }
  await page.getByText('Saved', {exact:true}).filter({visible:true}).waitFor();
  await page.waitForFunction(() => typeof window.__savedUnloadPrevented === 'boolean');
  const savedUnloadPrevented = await page.evaluate(() => window.__savedUnloadPrevented);
  check(savedUnloadPrevented === false, `The first completed Save commit blocks unload: ${savedUnloadPrevented}`);
  await page.waitForFunction(() => window.__desktop.pendingWork === false);
  await page.unroute('**/api/document', holdSave);

  let releaseSource;
  const sourceGate = new Promise(resolve => { releaseSource = resolve; });
  const holdSource = async route => { await sourceGate; await route.continue(); };
  await page.route('**/api/document-source', holdSource);
  try {
    await page.getByRole('button', {name:'Source', exact:true}).click();
    await refused(/still working on the document/);
  } finally { releaseSource(); }
  await page.locator('[data-document-tab][data-active=true]').getByTestId('source-view').waitFor();
  await page.unroute('**/api/document-source', holdSource);
  await page.getByRole('button', {name:'Edit', exact:true}).click();

  let releaseAsset;
  const assetGate = new Promise(resolve => { releaseAsset = resolve; });
  const holdAsset = async route => { if (route.request().method() === 'POST') await assetGate; await route.continue(); };
  await page.route('**/api/asset?*', holdAsset);
  try {
    await page.getByText('Alpha. Unsaved Saved', {exact:true}).filter({visible:true}).click();
    await page.keyboard.press('End');
    await editor.evaluate(async element => {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 8;
      const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      const data = new DataTransfer(); data.items.add(new File([png], 'update-test.png', {type:'image/png'}));
      element.dispatchEvent(new ClipboardEvent('paste', {clipboardData:data, bubbles:true, cancelable:true}));
    });
    await page.locator('[data-operation="adding-image"]').waitFor({state:'attached'});
    await refused(/An image is still being added/);
  } finally { releaseAsset(); }
  await page.locator('[data-document-tab][data-active=true] [data-block="figure"]').waitFor();
  await page.waitForFunction(() => document.querySelector('[data-testid="status"]')?.getAttribute('data-operation') !== 'adding-image');
  await page.unroute('**/api/asset?*', holdAsset);
  await page.getByRole('button', {name:'Save', exact:true}).click();
  await page.getByText('Saved', {exact:true}).filter({visible:true}).waitFor();

  // The title-strip button waits for the answer, and a refusal is one notification that the next press replaces.
  const reason = 'A CLI daemon is using this installation.';
  const refusals = page.locator('.notification-center').getByText(reason, {exact:true});
  for (let press = 0; press < 2; press++) {
    await page.evaluate(reason => {
      window.__desktop.refusal = new Promise(resolve => { window.__desktop.refuse = () => resolve({ok:false, reason}); });
    }, reason);
    await update.click();
    await expect(update).toHaveAttribute('aria-disabled', 'true');
    await expect(bell).toHaveAttribute('aria-description', 'Notifications: none');
    await page.evaluate(() => window.__desktop.refuse());
    await expect(refusals.filter({visible:true})).toHaveCount(1);
    await expect(bell).toHaveAttribute('aria-description', 'Notifications: Error, 1');
    await expect(update).not.toHaveAttribute('aria-disabled', 'true');
    await expect(update).toBeFocused();
  }
  await page.evaluate(() => { window.__desktop.refusal = undefined; });

  // With everything saved, the Editor allows the restart without a question from either place.
  await update.click();
  await expect.poll(async () => (await calls()).at(-1)).toBe('install:true');
  await expect(bell).toHaveAttribute('aria-description', 'Notifications: none');
  await expect(review).toHaveCount(0);
  await push({phase:'installing', ...offer});
  await expect(update).toHaveAttribute('aria-disabled', 'true');
  await push({phase:'downloaded', ...offer});
  await settings.click(); await dialog.waitFor();
  await dialog.getByRole('button',{name:'Updates',exact:true}).click();
  await restart.click();
  await expect.poll(async () => (await calls()).slice(-2)).toEqual(['install:true', 'install:true']);
  await expect(review).toHaveCount(0);
  const recorded = await calls();
  check(JSON.stringify(recorded) === JSON.stringify(['logs', 'logs', 'channel:beta', 'check', 'notes:', 'download', 'notes:0.3.0-beta.1', 'install:false', 'install:false', 'install:true', 'install:true']),
    `Unexpected Desktop calls ${JSON.stringify(recorded)}`);

  // Restore the baseline display state for the screen comparison (mock version 0.2.0,
  // Stable, idle, no records); the updater interaction assertions above are complete.
  await stable.selectOption('stable');
  await expectSteadyLayout(dialog, async () => {
    await push({phase:'idle'});
    await waitForStatus('Litzio checks for updates automatically.');
  });
  await page.keyboard.press('Escape'); await dialog.waitFor({state:'detached'});

  // The actual screen stays bounded with every category and both languages, using the
  // same traversal for geometry assertions and optional manual-review captures.
  const screenResults = [];
  for (const language of ['en', 'ko']) {
    for (const width of [1440, 640]) {
      await page.setViewportSize({width, height:900});
      await waitForExplorerLayout(page);
      const expand = page.getByRole('button',{name:language === 'en' ? 'Expand Explorer' : '탐색기 펼치기',exact:true});
      if (await expand.isVisible()) await expand.click();
      await page.getByRole('button',{name:language === 'en' ? 'Settings' : '설정',exact:true}).click();
      await dialog.waitFor();
      check(await dialog.getByRole('button',{name:language === 'en' ? 'Open document settings' : '문서 설정 열기',exact:true}).count() === 0,
        'Settings offers the removed document settings entry');
      for (const [category, name] of language === 'en'
        ? [['appearance','Appearance & language'],['recovery','Saving & recovery'],['updates','Updates'],['about','About']]
        : [['appearance','화면 및 언어'],['recovery','저장 및 복구'],['updates','업데이트'],['about','정보']]) {
        const entry = dialog.getByRole('button',{name,exact:true});
        await entry.click();
        check(await entry.getAttribute('aria-current') === 'page', 'Current category has no accessible cue');
        const geometry = await dialog.evaluate(n => {
          const box = n.getBoundingClientRect();
          const content = n.querySelector('.settings-content-inner').getBoundingClientRect();
          const nav = n.querySelector('.settings-navigation').getBoundingClientRect();
          const main = n.querySelector('.settings-content').getBoundingClientRect();
          return {x:box.x,y:box.y,width:box.width,height:box.height,
            overflow:n.scrollWidth > n.clientWidth || n.querySelector('.settings-content').scrollWidth > n.querySelector('.settings-content').clientWidth,
            bounded:content.width <= parseFloat(getComputedStyle(n.querySelector('.settings-content-inner')).maxWidth) + 1,
            columns:Math.abs(main.top - nav.top) < 1 && main.left >= nav.right, dpr:devicePixelRatio, zoom:visualViewport.scale};
        });
        check(geometry.x >= 0 && geometry.y > 0 && geometry.width <= width && geometry.y + geometry.height <= 901,
          `Settings is outside its shell area: ${JSON.stringify(geometry)}`);
        check(!geometry.overflow && geometry.bounded && geometry.columns,
          `Settings layout failed at ${language}/${width}/${category}: ${JSON.stringify(geometry)}`);
        if((category === 'updates' || category === 'about') && width === 1440) {
          if (category === 'about') await page.waitForFunction(()=>!!document.querySelector('[data-testid="cli-integration"] button'));
          const ends = await dialog.evaluate(n=>{
            const right = element=>{const range=document.createRange();range.selectNodeContents(element);return range.getBoundingClientRect().right;};
            const reference=n.querySelector('.shared-row').getBoundingClientRect().right;
            const values=[...n.querySelectorAll('.shared-row .settings-row-control')].filter(element=>element.checkVisibility()).map(right);
            const actions=[...n.querySelectorAll('.settings-section:not(.settings-section--stacked) > .settings-actions')].map(group=>[...group.querySelectorAll('button')].at(-1)?.getBoundingClientRect().right);
            return {reference,values,actions};
          });
          if (category === 'updates') {
            await expect(dialog.getByRole('button',{name:language === 'en' ? 'Change history' : '변경 이력',exact:true})).toBeVisible();
            const aligned = await dialog.evaluate(n => {
              const version = n.querySelector('[data-testid="app-version"]').closest('.shared-row');
              const update = n.querySelector('[data-testid="settings-update-section"] .shared-row');
              const sameLine = elements => {
                const boxes = elements.map(element => element.getBoundingClientRect());
                const center = box => box.top + box.height / 2;
                return boxes.length === 2 && boxes.every(box => box.width && box.height && Math.abs(center(box) - center(boxes[0])) < 1);
              };
              return sameLine([...version.querySelectorAll('[data-testid="app-version"],button')]) &&
                sameLine([...update.querySelectorAll('button')]) && version.getBoundingClientRect().bottom <= update.getBoundingClientRect().top;
            });
            check(aligned, `Installed version and update actions need two separate aligned rows at ${language}/${width}`);
          }
          check(ends.values.length>0 && [...ends.values,...ends.actions].every(right=>Math.abs(right-ends.reference)<1),
            `${category} values and final action buttons must share an end line: ${JSON.stringify(ends)}`);
        }
        if(category === 'appearance' && width === 640) {
          check(await dialog.locator('.shared-row').evaluateAll(rows=>rows.every(row=>{
            const label=row.querySelector('.settings-label').getBoundingClientRect(), value=row.querySelector('.settings-row-control').getBoundingClientRect();
            return value.top>=label.bottom && Math.abs(value.left-label.left)<1 && row.scrollWidth<=row.clientWidth;
          })), 'Settings values must stack at the minimum supported window width');
        }
        if(category === 'recovery' && width === 1440) {
          check(await dialog.locator('.shared-section-card > .shared-row').first().evaluate(row=>{
            const label=row.querySelector('.settings-label').getBoundingClientRect(), control=row.querySelector('.settings-row-control button').getBoundingClientRect();
            return label.right<=control.left && label.top<control.bottom;
          }), 'Row containers changed the neighboring recovery layout');
        }
        const scrollState = await dialog.evaluate(n => ({
          scrollers:[n,...n.querySelectorAll('*')].filter(e => e.scrollTop).map(e => ({className:e.className,top:e.scrollTop})),

          nav:n.querySelector('.settings-navigation').getBoundingClientRect().toJSON(),
        }));
        screenResults.push({language,width,category,...geometry,scrollState});
        await capture(`settings-${language}-${category}-${width}`);
        const lastControl = dialog.locator('.settings-content :is(button, select, input):visible').last();
        await lastControl.scrollIntoViewIfNeeded();
        check(await lastControl.isVisible(), `Last control unreachable at ${width}/${category}`);
        await dialog.locator('.settings-content').evaluate(n => n.scrollTop = 0);
      }
      // Resizing Settings keeps its Sidebar opener available at every supported width.
      await page.setViewportSize({width:width === 1440 ? 640 : 1440,height:900});
      await page.keyboard.press('Escape'); await dialog.waitFor({state:'detached'});
      await page.getByRole('button',{name:language === 'en' ? 'Settings' : '설정',exact:true})
        .and(page.locator(':focus')).waitFor();
      if (width === 1440) {
        // The remaining Command center entry reveals/focuses the inline block at supported widths.
        for (const closeWidth of [640, 1440]) {
          await page.setViewportSize({width:1440,height:900});
          await page.keyboard.press('Control+Slash');
          const center = page.getByRole('dialog',{name:language === 'en' ? 'Command center' : '커맨드 센터',exact:true});
          await center.getByRole('combobox').fill(language === 'en' ? '> Document settings' : '> 문서 설정');
          await page.setViewportSize({width:640,height:900});
          await center.getByRole('option',{name:language === 'en' ? 'Document settings…' : '문서 설정…',exact:true}).click();
          await center.waitFor({state:'detached'});
          const name = language === 'en' ? 'Document settings' : '문서 설정';
          const body = page.getByRole('region',{name,exact:true}).locator('.display-settings');
          const disclosure = page.getByRole('button',{name,exact:true});
          await body.waitFor();
          await disclosure.and(page.locator(':focus')).waitFor();
          await page.setViewportSize({width:closeWidth,height:900});
          await page.keyboard.press('Escape'); await body.waitFor({state:'hidden'});
          if (!await disclosure.evaluate(n=>n===document.activeElement)) throw Error('Inline settings lost focus after resize');
        }
      }
    }
    // Change through the actual preference control; never rewrite UI text in a capture.
    const expand = page.getByRole('button',{name:language === 'en' ? 'Expand Explorer' : '탐색기 펼치기',exact:true});
    if (await expand.isVisible()) await expand.click();
    await page.getByRole('button',{name:language === 'en' ? 'Settings' : '설정',exact:true}).click();
    await page.getByTestId('ui-language').selectOption(language === 'en' ? 'ko' : 'en');
    await page.keyboard.press('Escape'); await dialog.waitFor({state:'detached'});
  }
  await page.setViewportSize({width:1440,height:900});
  // Started without a document, nothing can be lost: the start allows the restart.
  // Close the saved tabs so navigation memory also deliberately starts empty (#383).
  await page.getByRole('button',{name:'Close technical-document.md',exact:true}).click();
  // Closing the last tab in full screen returns to the normal layout, and the next opened tab stays there.
  const fullScreenShell = page.locator('.app-shell--fullscreen');
  await page.keyboard.press('F11');
  await expect(fullScreenShell).toBeVisible();
  await page.keyboard.press('Control+w');
  await page.getByTestId('document-start').waitFor();
  await expect(fullScreenShell).toHaveCount(0);
  await openPath(page, file);
  const lastTab = page.getByRole('button',{name:'Close updates.md',exact:true});
  await lastTab.waitFor();
  await expect(fullScreenShell).toHaveCount(0);
  await lastTab.click();
  const firstRequest = route => route.request().method() === 'GET' ? route.fulfill({json:{start:true}}) : route.continue();
  await page.route(/\/api\/document$/, firstRequest);
  try {
    await page.reload();
    await page.getByTestId('document-start').waitFor();
    await page.getByRole('button',{name:'Settings',exact:true}).click();
    await expect(dialog).toBeVisible();
    check(await dialog.getByRole('button',{name:'Open document settings',exact:true}).count() === 0, 'Start offers document settings');
    await closeSettingsDialog(page);
    await dialog.waitFor({state:'detached'});
    await push({phase:'downloaded', ...offer});
    await update.click();
    await page.waitForFunction(() => window.__desktop.calls.some(call => call[0] === 'install'));
    check(JSON.stringify(await calls()) === JSON.stringify(['install:true']), `The start refused the restart: ${JSON.stringify(await calls())}`);
  } finally {
    await page.unroute(/\/api\/document$/, firstRequest);
  }
  return {calls: recorded, screenResults, separatorGeometry};
}
