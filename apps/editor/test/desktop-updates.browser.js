// The Desktop app's Editor UI with a stand-in for its bridge: Settings → Updates and About, the release channel,
// update notifications and the restart check the Desktop app asks before installing. The browser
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
  await page.getByRole('button', {name:'Plugin settings', exact:true}).click();
  await expect(page.getByRole('button', {name:'Update Weather', exact:true})).toBeVisible();
  await closeSettingsDialog(page);
  await expect(pluginBell).toHaveAttribute('aria-description', 'Notifications: none');
  updates = [{ ...candidate, contentId: 'second' }, { id: 'fixture.calendar', name: 'Calendar', version: null, contentId: 'another' }];
  await refresh();
  await expect(pluginBell).toHaveAttribute('aria-description', 'Notifications: Information, 1');
  await pluginBell.click();
  await expect(page.getByText('2 plugin updates available')).toBeVisible();
  await page.unroute('**/api/plugin-screens', screens);
  await page.unroute('**/api/plugins', installed);
  await refresh();
  await expect(pluginBell).toHaveAttribute('aria-description', 'Notifications: none');
  await page.getByRole('button', {name:'Settings',exact:true}).click();
  for (const name of ['Updates', 'About']) check(await page.getByRole('button',{name,exact:true}).count() === 0, 'Browser exposes Desktop-only category');
  check(await page.getByTestId('cli-integration').count() === 0, 'Browser exposes Desktop CLI integration');
  check(await page.getByRole('button',{name:'Open log folder',exact:true}).count() === 0, 'Browser exposes Desktop logs');
  await page.getByRole('button',{name:'Plugins',exact:true}).click();
  await page.getByRole('tab',{name:'Other sources',exact:true}).click();
  await expect(page.getByRole('button',{name:'More ways to add',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Open plugin folder',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Saving & recovery',exact:true}).click();
  check(await page.getByRole('heading',{name:'Local recovery',exact:true}).isVisible() && !await page.getByTestId('app-version').count(), 'Browser settings mixed recovery with Desktop-only information');
  await page.keyboard.press('Escape');
  // Without the bridge the same button shows the connected Host's account and nothing to act on.
  const userButton = page.getByRole('button', {name:/^User info/});
  const userCard = page.getByRole('dialog', {name:'User info', exact:true});
  await userButton.click();
  await expect(userCard).toContainText('Run as');
  await expect(userCard.getByRole('status')).toHaveText('Connected');
  await expect(userCard.getByRole('button')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(userButton).toBeFocused();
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
    const info = {version:'0.2.0', channel:sessionStorage.getItem('update-channel') || 'stable', updatesSupported:true, update:{phase:'idle'}, seenUpdate:sessionStorage.getItem('update-seen')};
    const calls = JSON.parse(sessionStorage.getItem('update-calls') || '[]');
    window.__desktop = {restart: () => restartCheck(), connected:true, calls, info, push(state) { info.update = state; for (const listener of listeners) listener(state); }};
    window.__cli = {state:{status:'off'}, calls:[], pending:false, fail:false};
    window.litzioDesktop = {
      reportPendingWork: pending => { window.__desktop.pendingWork = pending; },
      onReopen: listener => { window.__desktop.reopen = listener; },
      hostConnection: async () => {
        if (!sessionStorage.getItem("tested-offline-start")) {
          sessionStorage.setItem("tested-offline-start", "1");
          throw Error("Daemon startup failed");
        }
        return {url: location.origin, productVersion: info.version, desktopVersion: info.version};
      },
      daemonInfo: async () => ({state: window.__desktop.connected ? 'running' : 'unreachable', url:'http://127.0.0.1:25887', launcher:'cli-start', productVersion:'0.2.0', protocolVersion:'1', pid:1234, startedAt:'2026-11-04T00:00:00Z', daemonHome:'C:/temporary/daemon/beta', executable:'C:/Litzio/Litzio.exe', roots:[], nonLoopback:false}),
      checkDaemon: async () => { if (!window.__desktop.connected) throw Error('Disconnected'); },
      reconnectDaemon: async () => { calls.push(['reconnect']); if (window.__desktop.failure) throw Error(window.__desktop.failure); window.__desktop.connected = true; return {url:location.origin, instanceId:'fixture-instance', productVersion:info.version, desktopVersion:info.version}; },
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
        const answer = restartCheck ? restartCheck() : {ok:false, reason:'no restart check'};
        calls.push(['install', answer]);
        return answer;
      },
      markUpdateSeen: async (version) => { calls.push(['seen', version]); info.seenUpdate = version; },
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
  await expect(userButton).toHaveAccessibleName('User info — Unreachable');
  await page.getByRole("listitem").filter({has:page.getByTestId("daemon-disconnected")}).getByRole("button", {name:"Dismiss notification"}).click();
  // A failed Reconnect in the card hands over to the dismissed notice, which has the reason and Force restart.
  await page.evaluate(() => { window.__desktop.failure = 'Daemon startup failed'; });
  await userButton.press("Enter");
  await userCard.getByRole("button", {name:"Reconnect",exact:true}).click();
  await expect(userCard).toHaveCount(0);
  await expect(page.getByTestId("daemon-disconnected").getByRole("button", {name:"Reconnect"})).toBeFocused();
  await page.evaluate(() => { window.__desktop.failure = null; });
  expect(await page.evaluate(() => ({
    pending: window.__desktop.pendingWork,
    restart: window.__desktop.restart().ok,
    prevented: !window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
  }))).toEqual({pending:false, restart:true, prevented:false});
  await page.evaluate(() => window.__desktop.reopen());
  await ready();
  expect(await page.evaluate(() => window.__desktop.calls.filter(([name]) => name === "reconnect").length)).toBe(2);
  await page.waitForFunction(() => window.__desktop.pendingWork === false);
  // The connection is watched while the card is closed, and the card itself can restore it.
  await page.evaluate(() => { window.__desktop.connected = false; });
  await expect(userButton).toHaveAccessibleName('User info — Unreachable', {timeout:12000});
  await expect(userCard).toHaveCount(0);
  await userButton.click();
  await capture('user-card-disconnected');
  await userCard.getByRole("button", {name:"Reconnect",exact:true}).click();
  await expect(userCard.getByRole('status')).toHaveText('Connected');
  await expect(userCard).toBeFocused();
  await expect(userButton).toHaveAccessibleName('User info');
  await page.keyboard.press('Escape');
  await expect(userButton).toBeFocused();
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  await page.getByRole('button',{name:'Plugins',exact:true}).click();
  await page.getByRole('tab',{name:'Other sources',exact:true}).click();
  const pluginFolder = page.getByRole('button',{name:'Open plugin folder',exact:true});
  await expect(pluginFolder).toBeVisible();
  await pluginFolder.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(pluginFolder).toBeFocused();
  await expect(page.getByText('Opens the folder for plugin sources. Plugin folders stay here after removal from the list.',{exact:true})).toBeVisible();
  await pluginFolder.press('Enter');
  const pluginFolderError = page.getByText('Could not open the plugin folder.',{exact:true});
  await expect(pluginFolderError).toBeVisible();
  await pluginFolder.click();
  await expect(pluginFolderError).toHaveCount(0);
  check(await page.evaluate(() => JSON.stringify(window.__desktop.calls.filter(([name]) => name === 'plugin-folder')) === '[["plugin-folder"],["plugin-folder"]]'), 'Plugin folder should use the Desktop action without a path');
  await page.keyboard.press('Escape');
  await page.getByTestId('settings-dialog').waitFor({state:'detached'});
  // Shared production controls; only the native boundary is a bridge stand-in.
  await userButton.click();
  await userCard.getByRole('button', {name:'Open in browser',exact:true}).click();
  await expect(userCard).toHaveCount(0);
  check(await page.evaluate(() => window.__desktop.calls.some(call => call[0] === 'browser')), 'Open in browser did not call the Desktop opener');
  for (const width of screenshots ? [1440,640] : [640]) {
    await page.setViewportSize({width,height:1000});
    // A window lower than the card keeps all of it on screen and scrolls inside.
    for (const height of [260, 1000]) {
      await page.setViewportSize({width,height});
      await userButton.click();
      const box = await userCard.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0); expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width); expect(box.y + box.height).toBeLessThanOrEqual(height);
      await userCard.getByRole('button', {name:'View in Settings',exact:true}).scrollIntoViewIfNeeded();
      if (height === 1000) await capture(`user-card-${width}`);
      await page.keyboard.press('Escape');
      await expect(userCard).toHaveCount(0);
    }
    await page.getByRole('button', {name:'Settings',exact:true}).click();
    await page.getByRole('button', {name:'About',exact:true}).click();
    await page.getByText('Running', {exact:true}).waitFor();
    check(await page.getByText('http://127.0.0.1:25887', {exact:true}).isVisible(), 'Daemon address missing');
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
        for(const [index,category] of ['appearance','recovery','plugins','assistant','about'].entries()) {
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
  await userButton.click();
  await userCard.getByRole('button', {name:'Stop background service',exact:true}).click();
  await page.getByTestId('daemon-disconnected').waitFor();
  if (screenshots) { await page.setViewportSize({width:1440,height:1000}); await capture('daemon-disconnected-1440'); await page.setViewportSize({width:640,height:1000}); }
  await capture('daemon-disconnected-640');
  const raw = "Error invoking remote method 'desktop:host-connection': Error: Recorded daemon (pid 1234) is not responding or incompatible: fetch failed";
  await page.evaluate(raw => { window.__desktop.failure = raw; }, raw);
  await page.getByRole('button', {name:'Reconnect',exact:true}).click();
  const connectionNotice = page.getByTestId('daemon-disconnected');
  await connectionNotice.getByText('The local background service is not responding or is incompatible.', {exact:true}).waitFor();
  check(!await connectionNotice.getByText(`Error: ${raw}`, {exact:true}).isVisible(), 'IPC diagnostic is always visible');
  await connectionNotice.getByText('Details', {exact:true}).click();
  await connectionNotice.getByText(`Error: ${raw}`, {exact:true}).waitFor();
  await connectionNotice.getByText('Details', {exact:true}).click();
  await page.evaluate(() => { window.__desktop.failure = null; });
  const reconnectedScreens = page.waitForResponse('**/api/plugin-screens');
  await page.getByRole('button', {name:'Reconnect',exact:true}).click();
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
  // Activity bar items name their action; the tooltip names the offered version.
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
      const labels = {checking:'Checking…','no-stable-release':'No Stable release','up-to-date':'Up to date',available:'Update available',downloading:'Downloading…',downloaded:'Downloaded',installing:'Installing…',error:'Update failed'};
      check(await status.innerText() === labels[await detail.getAttribute('data-phase')], 'Update Status must be a short label separate from its explanation');
    }
  };
  const notice = page.getByTestId('update-notice');

  // Built-in task entries precede Settings in the Activity bar; retain the real keyboard route through the bar.
  await bar.getByRole('button', {name:/^(Collapse|Expand) Explorer$/}).focus();
  await page.keyboard.press('ArrowDown');
  check(await bar.locator('[data-activity-id="assistant"]').evaluate(node => node === document.activeElement), 'ArrowDown from Explorer did not reach Assistant');
  await page.keyboard.press('ArrowDown');
  const workflows = bar.getByRole('button', {name:'Workflows', exact:true});
  check(await workflows.evaluate(node => node === document.activeElement), 'ArrowDown from Assistant did not reach Workflows');
  await page.keyboard.press('ArrowDown');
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
  await push({phase:'no-stable-release'});
  await waitForStatus('No Stable release has been published yet.');
  check(await status() === 'No Stable release has been published yet.', 'Stable absence is not explained');
  check(await notice.count() === 0, 'Stable absence displayed an update notification');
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

  // One Settings dot acknowledges the viewed version, with Explorer expanded or collapsed and across reloads.
  const dot = page.getByTestId('settings-update-dot');
  const bell = page.locator('.shell-notifications .notification-center > button');
  const updateNotification = message => page.getByRole('status').filter({hasText: message});
  const expectUpdateCount = count =>
    expect(bell).toHaveAttribute('aria-description', count ? `Notifications: Information, ${count}` : 'Notifications: none');
  await push({phase:'available', version:'0.3.0-beta.0', prerelease:true});
  await expectUpdateCount(1);
  await expect(bell).toHaveAttribute('aria-expanded', 'false');
  await bell.click();
  await updateNotification('New version 0.3.0-beta.0 available').waitFor();
  await page.getByRole('button', {name:'Dismiss notification', exact:true}).click();
  await expectUpdateCount(0);
  await expect(dot).toBeVisible();

  await push({phase:'available', version:'0.3.0-beta.1', prerelease:true});
  await dot.waitFor();
  await expectUpdateCount(1);
  await expect(bell).toHaveAttribute('aria-expanded', 'false');
  check(await notice.count() === 0, 'Top update banner remains');
  check(await settings.getAttribute('aria-label') === 'Settings, new version available', 'Update cue has no accessible name');
  await tooltipOf(settings, 'New version 0.3.0-beta.1 available');
  for (const width of [1440,640]) {
    await page.setViewportSize({width,height:900});
    await page.waitForFunction(width=>document.querySelector('.app-shell').classList.contains('app-shell--navigation-overlay') === (width<1100),width);
    const expand=page.getByRole('button',{name:'Expand Explorer',exact:true});
    if(await expand.isVisible()) await expand.click();
    const geometry = await dot.evaluate(n => { const r=n.getBoundingClientRect(); return {width:r.width,height:r.height}; });
    check(geometry.width === 8 && geometry.height === 8, 'Update dot is not 8px');
    if (screenshots) await page.screenshot({path:`tmp/665/after-en-dark-${width}.png`});
  }
  await page.getByRole('button',{name:'Collapse Explorer',exact:true}).click();
  check(await dot.isVisible(), 'Collapsed Explorer lost the update dot');
  if (screenshots) await page.screenshot({path:'tmp/665/after-en-dark-640-rail.png'});
  await settings.click();
  await dialog.waitFor();
  await waitForStatus('Litzio 0.3.0-beta.1 (Beta) is available. You have 0.2.0.');
  check(await dialog.getByRole('button',{name:'Updates',exact:true}).getAttribute('aria-current') === 'page', 'Dot did not open Updates');
  check((await page.getByTestId('settings-update-section').getAttribute('class')).includes('settings-update-highlight'), 'Update section is not highlighted');
  await dot.waitFor({state:'detached'});
  await capture('update-highlight-en-dark-640');
  await page.keyboard.press('Escape'); await dialog.waitFor({state:'detached'});
  check(await settings.evaluate(n => n === document.activeElement), 'Activity bar Settings lost return focus');
  await page.getByRole('button',{name:'Expand Explorer',exact:true}).click();
  await settings.click(); await dialog.waitFor();
  check(await dialog.getByRole('button',{name:'Appearance & language',exact:true}).getAttribute('aria-current') === 'page', 'Seen update changed default Settings category');
  await page.keyboard.press('Escape'); await dialog.waitFor({state:'detached'});
  // Reload re-reads the persisted acknowledgement; the mock Host preserves preferences.
  await page.evaluate(() => { sessionStorage.setItem('update-seen', window.__desktop.info.seenUpdate); sessionStorage.setItem('update-channel',window.__desktop.info.channel); sessionStorage.setItem('update-calls',JSON.stringify(window.__desktop.calls)); });
  await page.reload(); await ready();
  // Desktop startup supplies an explicit initial path, so reopen the scratch document after reload.
  await openPath(page, file);
  await push({phase:'available', version:'0.3.0-beta.1', prerelease:true});
  await settings.click(); await dialog.waitFor();
  await dialog.getByRole('button',{name:'Updates',exact:true}).click();
  await waitForStatus('Litzio 0.3.0-beta.1 (Beta) is available. You have 0.2.0.');
  check(await dot.count() === 0, 'Viewed version notified after reload');
  // About is not where the version is shown, so an offer arriving there stays unseen.
  await dialog.getByRole('button',{name:'About',exact:true}).click();
  await dialog.getByText('Running', {exact:true}).waitFor();
  await push({phase:'available', version:'0.3.0-beta.2', prerelease:true});
  await dot.waitFor();
  check(await page.evaluate(() => window.__desktop.info.seenUpdate) === '0.3.0-beta.1', 'Opening About acknowledged the offered version');
  await page.keyboard.press('Escape'); await dialog.waitFor({state:'detached'});
  await expectUpdateCount(1);
  await expect(bell).toHaveAttribute('aria-expanded', 'false');
  await bell.click();
  const nextOffer = updateNotification('New version 0.3.0-beta.2 available');
  await nextOffer.getByRole('button', {name:'Updates', exact:true}).click();
  await dialog.waitFor();
  await waitForStatus('Litzio 0.3.0-beta.2 (Beta) is available. You have 0.2.0.');
  await expect(dialog.getByRole('button', {name:'Updates', exact:true})).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('settings-update-section')).toHaveClass(/settings-update-highlight/);
  await expect(dot).toHaveCount(0);
  await expectUpdateCount(0);
  await expect(bell).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', {name:'Download update'}).click();
  await push({phase:'downloading', version:'0.3.0-beta.2', prerelease:true, percent:42.5, transferred:425, total:1000});
  await page.getByRole('progressbar', {name:'Update download'}).and(page.locator('[value="42.5"]')).waitFor({state:'attached', timeout:5000});
  await beta.and(page.locator(':disabled')).waitFor({state:'attached', timeout:5000});
  check(await page.getByRole('progressbar', {name:'Update download'}).getAttribute('value') === '42.5', 'Download progress is not shown');
  check(!await beta.isEnabled(), 'The channel can change during a download');
  await push({phase:'downloaded', version:'0.3.0-beta.2', prerelease:true});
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
  const refused = async expected => {
    await settings.click(); await dialog.waitFor();
    await dialog.getByRole('button',{name:'Updates',exact:true}).click();
    await restart.click();
    await page.getByTestId('update-problem').waitFor();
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
    await refused(/A save is in progress/);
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

  // With everything saved, the Editor allows the restart without a question.
  await settings.click(); await dialog.waitFor();
  await dialog.getByRole('button',{name:'Updates',exact:true}).click();
  await restart.click();
  await page.waitForFunction(() => window.__desktop.calls.some(call => call[0] === 'install' && call[1].ok));
  await expect(review).toHaveCount(0);
  const recorded = await calls();
  check(JSON.stringify(recorded) === JSON.stringify(['logs', 'logs', 'channel:beta', 'check', 'notes:', 'seen:0.3.0-beta.1', 'seen:0.3.0-beta.2', 'download', 'install:true']),
    `Unexpected Desktop calls ${JSON.stringify(recorded)}`);

  // Restore the baseline display state for the screen comparison (mock version 0.2.0,
  // Stable, idle, no records); the updater interaction assertions above are complete.
  await stable.selectOption('stable');
  await push({phase:'idle'});
  await waitForStatus('Litzio checks for updates automatically.');
  await page.keyboard.press('Escape'); await dialog.waitFor({state:'detached'});

  // Korean/light uses the same cue and direct destination, including a new offer while Updates is open.
  await settings.click(); await dialog.waitFor();
  await page.getByTestId('theme').selectOption('light');
  await page.getByTestId('ui-language').selectOption('ko');
  await page.keyboard.press('Escape'); await dialog.waitFor({state:'detached'});
  await push({phase:'available',version:'0.3.0-beta.3',prerelease:true});
  await dot.waitFor();
  const koreanSettings = bar.getByRole('button',{name:'설정, 새 버전 사용 가능',exact:true});
  await tooltipOf(koreanSettings, '새 버전 0.3.0-beta.3 사용 가능');
  for (const width of [1440,640]) {
    await page.setViewportSize({width,height:900});
    if (screenshots) await page.screenshot({path:`tmp/665/after-ko-light-${width}.png`});
  }
  await koreanSettings.click(); await dialog.waitFor(); await dot.waitFor({state:'detached'});
  check(await dialog.getByRole('button',{name:'업데이트',exact:true}).getAttribute('aria-current') === 'page', 'Korean cue did not open Updates');
  await dialog.getByText('새 버전 있음', {exact:true}).waitFor();
  await capture('update-highlight-ko-light-640');
  await push({phase:'available',version:'0.3.0-beta.4',prerelease:true});
  await page.waitForFunction(() => window.__desktop.info.seenUpdate === '0.3.0-beta.4');
  await page.keyboard.press('Escape'); await dialog.waitFor({state:'detached'});
  check(await dot.count() === 0, 'Offer viewed in open Updates was not acknowledged');
  await push({phase:'up-to-date',latest:'0.3.0-beta.4'});
  await page.getByRole('button',{name:'설정',exact:true}).click();
  await page.getByTestId('theme').selectOption('dark');
  await page.getByTestId('ui-language').selectOption('en');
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
        : [['appearance','표시·언어'],['recovery','저장·복구'],['updates','업데이트'],['about','정보']]) {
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
          const versionLine = category === 'about' || await dialog.getByTestId('settings-update-section').evaluate(n=>{const elements=[...n.querySelectorAll('[data-testid="app-version"],button')];return elements.every(element=>Math.abs(element.getBoundingClientRect().top-elements[0].getBoundingClientRect().top)<element.getBoundingClientRect().height);});
          check(versionLine, 'Version and update actions must share a line in a wide settings column');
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
          check(await dialog.locator('.shared-section > .shared-row').first().evaluate(row=>{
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
    await page.evaluate(() => { sessionStorage.removeItem('update-calls'); sessionStorage.removeItem('update-seen'); });
    await page.reload();
    await page.getByTestId('document-start').waitFor();
    await page.getByRole('button',{name:'Settings',exact:true}).click();
    await expect(dialog).toBeVisible();
    check(await dialog.getByRole('button',{name:'Open document settings',exact:true}).count() === 0, 'Start offers document settings');
    await closeSettingsDialog(page);
    await dialog.waitFor({state:'detached'});
    await push({phase:'downloaded', version:'0.3.0-beta.2', prerelease:true});
    await dot.waitFor();
    await settings.click(); await dialog.waitFor();
    await restart.click();
    await page.waitForFunction(() => window.__desktop.calls.some(call => call[0] === 'install'));
    check(JSON.stringify(await calls()) === JSON.stringify(['seen:0.3.0-beta.2','install:true']), `The start refused the restart: ${JSON.stringify(await calls())}`);
  } finally {
    await page.unroute(/\/api\/document$/, firstRequest);
  }
  return {calls: recorded, screenResults, separatorGeometry};
}
