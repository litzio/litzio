async (page, { expect, screenshots }) => {
  const settings = page.getByTestId('settings-dialog');
  const opener = page.getByRole('button', { name: 'Settings', exact: true });
  const close = settings.locator('[data-slot="dialog-close"]');
  const tabState = () => page.locator('.document-tab-row [role="tab"]').evaluateAll(tabs =>
    tabs.map(tab => ({ id: tab.id, selected: tab.getAttribute('aria-selected') })));
  const originalTabs = await tabState();
  expect(originalTabs.some(tab => tab.selected === 'true')).toBe(true);

  await opener.click();
  await expect(settings).toHaveAccessibleName('Settings');
  await expect(settings.getByRole('button', { name: 'Appearance & language' })).toBeFocused();
  expect(await settings.locator('.settings-navigation').evaluate(nav => nav.scrollWidth - nav.clientWidth)).toBe(0);
  expect(await tabState()).toEqual(originalTabs);
  await page.keyboard.press('Shift+Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(settings.getByRole('button', { name: 'Appearance & language' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(await tabState()).toEqual(originalTabs);

  const editor = page.locator('[data-document-tab][data-active="true"] .tiptap');
  await editor.click();
  const command = page.getByRole('dialog', { name: 'Command center' });
  for (const [name, category] of [['Settings', 'Appearance & language'], ['Manage highlight sets', 'Highlight sets']]) {
    await page.keyboard.press('Control+Slash');
    await command.getByRole('combobox').fill('> ' + name);
    await command.getByRole('option', { name, exact: true }).click();
    await expect(settings.getByRole('button', { name: category, exact: true })).toBeFocused();
    expect(await tabState()).toEqual(originalTabs);
    await page.keyboard.press('Escape');
    await expect(settings).toHaveCount(0);
    await expect(editor).toBeFocused();
    expect(await tabState()).toEqual(originalTabs);
  }

  await opener.click();
  await expect(settings).toBeVisible();
  await page.reload();
  await expect(editor).toBeVisible();
  await expect(opener).toBeEnabled();
  await expect(settings).toHaveCount(0);
  expect(await tabState()).toEqual(originalTabs);

  // Create a real local recovery record so the destructive action is reachable.
  await editor.click();
  await page.keyboard.type('Settings verification. ');
  await opener.click();
  // Let Settings take initial focus before the nested dialog tests its own focus return.
  await expect(settings.getByRole('button', { name: 'Appearance & language' })).toBeFocused();
  const recovery = settings.getByRole('button', { name: 'Saving & recovery', exact: true });
  await recovery.click();
  const clear = settings.getByRole('button', { name: 'Clear all…', exact: true });
  await clear.click();
  const confirm = page.getByRole('dialog', { name: 'Delete all recovery records?', exact: true });
  await expect(confirm).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirm).toHaveCount(0);
  await expect(clear).toBeFocused();
  await expect(settings).toBeVisible();
  await page.mouse.click(2, 2);
  await expect(settings).toHaveCount(0);
  await expect(opener).toBeFocused();

  await page.setViewportSize({ width: 640, height: 720 });
  await opener.click();
  await expect(settings).toBeVisible();
  const bounds = await settings.boundingBox();
  expect(bounds.x).toBeGreaterThan(0);
  expect(bounds.x + bounds.width).toBeLessThan(640);
  expect(bounds.width).toBeGreaterThan(580);
  await recovery.click();
  await expect(clear).toBeInViewport();
  await close.click();
  await expect(settings).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect((await tabState()).map(tab => tab.id)).toEqual(originalTabs.map(tab => tab.id));

  // Account connections work before any plugin is installed. Only the transport is synthetic.
  const button = name => settings.getByRole('button', { name, exact: true });
  let connection = { configured: false, status: 'disconnected', service: 'jira', revision: null };
  let release, expire = false;
  const url = 'https://jira.example.com';
  const connected = { service: 'jira', configured: true, status: 'connected', baseUrl: url, accountName: 'Sam Rivera', revision: 'fixture' };
  await page.route('**/api/connections', async route => {
    const { action, pat, baseUrl, revision } = route.request().postDataJSON();
    const receipt = { requestId: 'fixture', version: 1, scope: 'host', operation: 'connections.' + action, outcome: 'success' };
    if (action === 'register') {
      if (pat !== 'fixture' || baseUrl !== url) return route.fulfill({ json: { receipt: { ...receipt, outcome: 'failure' }, code: 'connection_expired' } });
      connection = connected;
    }
    if (action === 'check') {
      if (expire) connection = { ...connected, status: 'needs_reauth' };
      else await new Promise(resolve => { release = resolve; });
    }
    if (action === 'disconnect' && revision === connection.revision) connection = { configured: false, status: 'disconnected', service: 'jira', revision: null };
    await route.fulfill({ json: { receipt, connection } });
  });
  const captureAccount = async (name, width = 1440, height = 900) => {
    if (!screenshots) return;
    await page.setViewportSize({ width, height });
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: 'tmp/jira/' + name + '.png', animations: 'disabled' });
  };
  const stable = async (state, action) => {
    const distance = await expectSteadyLayout(settings, action);
    if (screenshots) expect(distance, state).toBe(0);
  };
  await page.setViewportSize({ width: 1440, height: 900 });
  await opener.click();
  await button('Account connections').click();
  const logo = settings.locator('.account-settings img[aria-hidden="true"]');
  await expect(logo).toBeVisible();
  await expect.poll(() => logo.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  await button('Connect').click();
  await expect(settings.getByRole('heading', { name: 'Connect Jira' }).locator('img[alt=""]')).toBeVisible();
  const server = settings.getByLabel('Server address');
  const pat = settings.getByLabel('Personal access token (PAT)');
  await expect(button('Sign in to connect')).toHaveCount(0);
  await stable('empty', async () => {
    await button('Connect').click();
    await expect(server).toHaveAttribute('aria-invalid', 'true');
  });
  await stable('long', async () => server.fill(url + '/' + 'x'.repeat(300)));
  await server.fill(url);
  await stable('empty PAT', async () => {
    await button('Connect').click();
    await expect(pat).toHaveAttribute('aria-invalid', 'true');
  });
  await pat.fill('refused');
  await stable('refused', async () => {
    await button('Connect').click();
    await expect(pat).toHaveAttribute('aria-invalid', 'true');
  });
  await pat.fill('fixture');
  await button('Connect').click();
  await expect(settings).toContainText('Sam Rivera');
  await button('Details').click();
  await stable('pending', async () => {
    await button('Check connection').click();
    await expect(settings).toContainText('Checking Jira connection');
    await expect.poll(() => typeof release).toBe('function');
  });
  await stable('verified', async () => {
    release();
    await expect(settings).toContainText('Jira connection verified.');
  });
  expire = true;
  await stable('expired', async () => {
    await button('Check connection').click();
    await expect(settings).toContainText('Reauthentication required');
  });
  await button('Change PAT').click();
  await expect(pat).toHaveValue('');
  await expect(server).toHaveValue(url);
  await button('Back to Jira').click();
  await button('Disconnect').click();
  const disconnect = page.getByRole('dialog', { name: 'Disconnect Jira?' });
  await expect(disconnect.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await disconnect.getByRole('button', { name: 'Disconnect' }).click();
  await expect(button('Connect')).toBeVisible();
  await close.click();
  await expect(settings).toHaveCount(0);
  const plugin = { id: 'fixture.jira', name: 'Jira Dashboard', connections: [{ service: 'jira' }], enabled: true, running: true };
  const screen = { plugin: plugin.id, id: 'main', title: plugin.name, icon: 'LayoutDashboard', entry: 'screen.jsx', primary: true,
    code: 'export default React => ({ openAccountConnections }) => React.createElement("button", { onClick: () => openAccountConnections({service:"jira",connect:true}) }, "Connect Jira")' };
  await page.route('**/api/plugins', route => route.fulfill({ json: { plugins: [plugin] } }));
  await page.route('**/api/plugin-screens', route => route.fulfill({ json: { screens: [screen] } }));
  await page.evaluate(() => window.dispatchEvent(new Event('plugins-changed')));
  await page.getByTestId('activity-bar').getByRole('button', { name: plugin.name }).click();
  await page.getByRole('button', { name: 'Connect Jira', exact: true }).click();
  await expect(pat).toBeVisible();
  await server.fill(url);
  await pat.fill('fixture');
  await button('Connect').click();
  await expect(settings).toHaveCount(0);
  await opener.click();
  await button('Account connections').click();
  await button('Details').click();
  await expect(settings).toContainText(plugin.name);
  await button('Open').click();
  await expect(settings).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Connect Jira', exact: true })).toBeVisible();
  await opener.click();
  await settings.getByTestId('ui-language').selectOption('ko');
  if (screenshots) {
    const capture = async (name, width, height) => {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `tmp/settings-modal-2410/${name}.png`, animations: 'disabled' });
    };
    const theme = settings.getByTestId('theme');
    await theme.selectOption('light');
    await capture('ko-1440-light', 1440, 900);
    await theme.selectOption('dark');
    await capture('ko-1440-dark', 1440, 900);
    await capture('ko-640-dark', 640, 720);
    await theme.selectOption('light');
    await capture('ko-640-light', 640, 720);
    await capture('ko-1920-light', 1920, 1080);
    await settings.getByRole('button', { name: '저장·복구', exact: true }).click();
    await settings.getByRole('button', { name: '모두 지우기…', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '모든 복구 기록을 삭제할까요?', exact: true })).toBeVisible();
    await capture('ko-1440-confirm', 1440, 900);
  }
  // Desktop bridge stand-in. No server sees a login cookie or issues a real token.
  connection = { configured: false, status: 'disconnected', service: 'jira', revision: null };
  const protocolVersion = await page.evaluate(async () => (await import('/shared/daemon-version.ts')).DAEMON_PROTOCOL);
  await page.route('**/daemon/health', route => route.fulfill({ json: { protocolVersion, productVersion: '0.2.0' } }));
  await page.addInitScript(connected => {
    const info = { version: '0.2.0', channel: 'stable', updatesSupported: true, update: { phase: 'idle' } };
    window.litzioDesktop = {
      jira: { login: async baseUrl => ({ baseUrl, accountName: connected.accountName }), cancel() {},
        issue: async input => { window.issued = input; return connected; } },
      startup: async () => ({}), reportPendingWork() {}, onReopen: () => () => {}, onRestartCheck: () => () => {},
      hostConnection: async () => ({ url: location.origin, productVersion: info.version, desktopVersion: info.version }),
      checkDaemon: async () => {}, onUpdateState: () => () => {}, setTheme: async theme => theme === 'dark',
      info: async () => info, setWindowBackground: async () => {}, launchAtLogin: async () => 'off',
      cliIntegration: async () => ({ status: 'off' }), changesHandled: async () => {},
    };
  }, connected);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  // The earlier recovery case intentionally left this draft for the next visit.
  await page.getByRole('button', { name: '나중에', exact: true }).click();
  await page.getByRole('button', { name: '설정', exact: true }).click();
  await settings.getByTestId('theme').selectOption('light');
  await button('계정 연결').click();
  await expect(button('연결')).toBeVisible();
  await captureAccount('empty');
  await button('연결').click();
  await settings.getByLabel('서버 주소').fill(url);
  await captureAccount('login');
  await button('PAT 직접 입력').click();
  await captureAccount('manual');
  await button('로그인으로 전환').click();
  await button('로그인해서 연결').click();
  await expect(settings).toContainText('Sam Rivera');
  expect(await page.evaluate(() => window.issued)).toBeUndefined();
  const tokenName = settings.getByLabel('토큰 이름');
  await stable('empty token name', async () => {
    await tokenName.fill('');
    await button('발급하고 연결').click();
    await expect(tokenName).toHaveAttribute('aria-invalid', 'true');
  });
  await tokenName.fill('Litzio');
  await tokenName.blur();
  await captureAccount('consent');
  await captureAccount('consent-wide', 1920, 1080);
  await button('발급하고 연결').click();
  await expect(button('상세')).toBeVisible();
  expect(await page.evaluate(() => window.issued)).toEqual({ baseUrl: url, revision: null, name: 'Litzio', expirationDuration: 90 });
  await captureAccount('connected');
  await button('상세').click();
  await expect(settings).toContainText(plugin.name);
  await captureAccount('detail');
  await button('연결 확인').click();
  await expect(settings).toContainText('재인증 필요');
  await captureAccount('expired');
  await button('표시·언어').click();
  await settings.getByTestId('theme').selectOption('dark');
  await button('계정 연결').click();
  await button('상세').click();
  await expect(settings).toContainText(plugin.name);
  await captureAccount('dark');
  await captureAccount('narrow', 640, 720);
  await button('다시 로그인').click();
  await button('로그인해서 연결').click();
  await expect(button('발급하고 연결')).toBeVisible();
  await captureAccount('consent-narrow', 640, 720);
  await close.click();
}
