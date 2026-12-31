async (page, { modelMenu, expect, screenshots, brand, closeSettingsDialog }) => {
  // #1904: provider CLI release status and the Host-run update in Assistant diagnostics. Synthetic Host values only.
  // #2415: the Copilot CLI line's next step: install it, sign in, then the usual update.
  // #2714: the Codex line's same steps: install it, sign in with the browser or its device code, the terminal after a failure.
  await page.evaluate(prefix => { localStorage.setItem(prefix + '.uiLanguage', 'ko'); localStorage.setItem(prefix + '.theme', 'light'); }, brand.storagePrefix);
  const expectCliLabel = async (button, label) => {
    await expect(button).toHaveText(label, { useInnerText: true });
    await expect(button).toHaveAccessibleName(label);
  };
  const settings = { provider: 'codex', model: 'gpt-6-luna', reasoningEffort: 'low', permissionMode: 'full-access', responseLanguage: 'ko', ollamaUrl: 'http://localhost:11434' };
  const model = { id: 'luna', model: 'gpt-6-luna', displayName: 'GPT Luna', description: '', defaultReasoningEffort: 'low', supportedReasoningEfforts: [{ reasoningEffort: 'low', description: '' }] };
  let version = { version: 'codex-cli 0.171.0', versionStatus: 'available', latestVersion: '0.172.0', latestCheckedAt: 1793590000000 }, reads = 0;
  let update = { provider: 'codex', status: 'idle', output: '' }, started = 0, codexStarts = [];
  let codex = { path: 'C:\\Example\\bin\\codex.exe', connected: true, account: { type: 'apiKey' } };
  let versionHeld, versionReads = 0;
  let copilot = { path: null, version: null, connected: false, error: 'Copilot CLI is unavailable on the Host.', versionStatus: 'unknown', updateUnavailable: 'missing', installable: true };
  let copilotRun = { provider: 'copilot', status: 'idle', output: '' }, copilotStarts = [];
  await page.route('**/api/assistant/settings*', route => route.fulfill({ json: settings }));
  await page.route('**/api/assistant/models*', route => route.fulfill({ json: { provider: route.request().url().includes('provider=copilot') ? 'copilot' : 'codex', updatedAt: 1, models: [model] } }));
  await page.route('**/api/assistant/environment*', route => route.fulfill({ json: { cwd: 'C:\\Example\\assistant', instructions: 'C:\\Example\\assistant\\AGENTS.md', skills: [] } }));
  await page.route('**/api/assistant/diagnostics*', async route => {
    if (route.request().url().includes('summary=version')) {
      versionReads++;
      await versionHeld;
      return route.fulfill({ json: { provider: 'codex', checkedAt: 1793590000000, path: codex.path, ...version } });
    }
    if (route.request().url().includes('provider=copilot') && route.request().url().includes('summary=account-usage')) {
      return route.fulfill({ json: { provider: 'copilot', checkedAt: Date.now(), copilotLimits: [
        { kind: 'premium_interactions', remaining: 75 }, { kind: 'chat', remaining: 62.5, resetsAt: 2145916800 },
      ] } });
    }
    if (!route.request().url().includes('cache=prefer')) reads++;
    if (route.request().url().includes('provider=copilot')) return route.fulfill({ json: { provider: 'copilot', checkedAt: 1793590000000, ...copilot } });
    // The panel's readiness, as the Host answers it: no path, version or install state; a sign-in carries the terminal option.
    if (route.request().url().includes('summary=readiness')) return route.fulfill({ json: { provider: 'codex', checkedAt: 1793590000000, path: null, version: null,
      connected: codex.connected, error: codex.error, ...(codex.connected ? { account: codex.account } : {}), ...(codex.account === null && codex.terminalLogin ? { terminalLogin: true } : {}) } });
    return route.fulfill({ json: { provider: 'codex', checkedAt: 1793590000000, mcp: [], rateLimits: [], ...codex, ...version } });
  });
  // Update, installation and sign-in share the executable's one run; each route reads it.
  await page.route('**/api/assistant/provider-*', route => {
    const request = route.request(), url = request.url(), body = request.method() === 'GET' ? undefined : request.postDataJSON();
    if (!url.includes('provider=copilot') && body?.provider !== 'copilot') {
      if (request.method() === 'DELETE') update = { ...update, status: 'failed', cancelled: true, finishedAt: Date.now() };
      else if (request.method() === 'POST') {
        const action = url.includes('provider-install') ? 'install' : url.includes('provider-login') ? 'login' : 'update';
        codexStarts.push(body.terminal ? 'terminal' : body.deviceCode ? 'device' : action);
        if (body.terminal) return route.fulfill({ json: { provider: 'codex', terminalOpened: true } });
        if (action === 'update') { started++; update = { provider: 'codex', status: 'running', startedAt: 1, output: 'Updating Codex…\n==> Resolved version: 0.172.0\n' }; }
        else if (action === 'install') update = { provider: 'codex', action, status: 'running', startedAt: Date.now(), output: 'Found Codex CLI [OpenAI.Codex] Version 0.179.0\n' };
        else update = { provider: 'codex', action, status: 'running', startedAt: Date.now(), output: '',
          ...(body.deviceCode ? { deviceCode: { url: 'https://auth.openai.com/codex/device', code: 'ABCD-12345' } } : { loginUrl: 'https://auth.openai.com/oauth/authorize?state=example' }) };
      }
      // As the Host does: only the sign-in's own read carries the address and the device code.
      return route.fulfill({ json: request.method() === 'GET' && url.includes('provider-login') ? update : { ...update, deviceCode: undefined, loginUrl: undefined } });
    }
    if (request.method() === 'DELETE') copilotRun = { ...copilotRun, status: 'failed', cancelled: true, exitCode: null, finishedAt: Date.now(), deviceCode: undefined };
    else if (request.method() === 'POST') {
      const action = url.includes('provider-install') ? 'install' : url.includes('provider-login') ? 'login' : 'update';
      copilotStarts.push(body.terminal ? 'terminal' : action);
      if (body.terminal) return route.fulfill({ json: { provider: 'copilot', terminalOpened: true } });
      copilotRun = action === 'install' ? { provider: 'copilot', action, status: 'running', startedAt: Date.now(), output: 'Found GitHub Copilot CLI [GitHub.Copilot] Version 1.0.124\nDownloading https://github.com/github/copilot-cli/releases/download/v1.0.124/copilot-win32-x64.zip\n' }
        : { provider: 'copilot', action, status: 'running', startedAt: Date.now(),
          output: '',
          deviceCode: { url: 'https://github.com/login/device', code: 'ABCD-1234' } };
    }
    // As the Host does: only the sign-in's own read carries the device code.
    if (request.method() === 'POST' && copilotRun.action === 'login') return route.fulfill({ json: { ...copilotRun, deviceCode: undefined } });
    return route.fulfill({ json: url.includes('provider-login') ? copilotRun : { ...copilotRun, deviceCode: undefined } });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.reload();
  await page.evaluate(() => { window.opened = []; window.open = url => { window.opened.push(url); return null; }; });
  await page.getByRole('button', { name: '설정', exact: true }).click();
  await page.getByRole('navigation', { name: '설정 분류' }).getByRole('button', { name: '비서', exact: true }).click();

  // #3015: the default provider's row says whether a newer version is out and updates from there. The version read neither
  // holds up the provider's state nor moves the row when it arrives; the diagnostics' own line stays as below.
  {
    const settingsDialog = page.getByTestId('settings-dialog'), rowUpdate = settingsDialog.getByTestId('assistant-cli-update');
    const row = settingsDialog.locator('.shared-row').filter({ has: page.getByRole('button', { name: 'Codex 모델', exact: true }) }), line = row.getByTestId('assistant-provider-version');
    const available = version, shot = async (name, sizes = [[1440, 'light'], [1440, 'dark']]) => {
      if (!screenshots) return;
      for (const [width, theme] of sizes) {
        await page.setViewportSize({ width, height: 1000 });
        await page.evaluate(value => { document.documentElement.dataset.theme = value; document.documentElement.style.colorScheme = value; }, theme);
        await page.mouse.move(0, 999);
        await settingsDialog.screenshot({ path: `tmp/3015/${name}-${width}-${theme}-ko.png` });
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; document.documentElement.style.colorScheme = 'light'; });
    };
    const reopen = async () => {
      // The closing settings screen must not start another provider check during its exit transition.
      const beforeClose = reads;
      await closeSettingsDialog(page);
      expect(reads).toBe(beforeClose);
      await page.getByRole('button', { name: '설정', exact: true }).click();
      await page.getByRole('navigation', { name: '설정 분류' }).getByRole('button', { name: '비서', exact: true }).click();
    };
    await expect(line).toHaveText('새 버전 0.172.0 있음 · 지금 0.171.0');
    let release;
    versionHeld = new Promise(resolve => { release = resolve; });
    await reopen();
    await expect(row).toContainText('사용 가능');
    await expect(line).toHaveCount(0);
    await expect(rowUpdate).toHaveCount(0);
    await shot('checking', [[1440, 'light']]);
    const { height } = await row.boundingBox();
    versionHeld = undefined; release();
    await expect(line).toHaveText('새 버전 0.172.0 있음 · 지금 0.171.0');
    expect((await row.boundingBox()).height).toBe(height);
    await expect(row).toContainText('사용 가능');
    await shot('available', [[1440, 'light'], [1440, 'dark'], [640, 'dark']]);

    await expectSteadyLayout(row, () => rowUpdate.click());
    await expectCliLabel(rowUpdate, '업데이트 중…');
    await expect(rowUpdate).toBeDisabled();
    await expect(line).toHaveText('0.171.0 → 0.172.0');
    await shot('running');
    // A failure stays on the row, with the button to try again; its output is in the diagnostics.
    update = { ...update, status: 'failed', exitCode: 1, finishedAt: 2, output: update.output + 'error: release download failed\n' };
    await expect(row).toContainText('업데이트하지 못함');
    await expect(row).not.toContainText('사용 가능');
    await expect(line).toHaveText('새 버전 0.172.0 있음 · 지금 0.171.0');
    await expect(rowUpdate).toBeEnabled();
    await expect(settingsDialog.getByTestId('assistant-cli-update-output')).toHaveCount(0);
    // The row already says it: the notification is kept without opening over the list.
    await expect(settingsDialog.getByRole('button', { name: '알림', exact: true })).toHaveAttribute('aria-expanded', 'false');
    await shot('failed', [[1440, 'light'], [1440, 'dark'], [640, 'dark']]);
    await rowUpdate.click();
    await expectCliLabel(rowUpdate, '업데이트 중…');
    version = { ...available, version: 'codex-cli 0.172.0', versionStatus: 'current' };
    update = { ...update, status: 'succeeded', exitCode: 0, finishedAt: 3 };
    await expect(line).toHaveText('0.172.0 · 최신 버전');
    await expect(rowUpdate).toHaveCount(0);
    await expect(row).toContainText('사용 가능');
    await shot('current');
    expect(codexStarts).toEqual(['update', 'update']);

    // A release that could not be read, or a CLI without its own update command: the installed version, and no button.
    update = { provider: 'codex', status: 'idle', output: '' };
    version = { version: 'codex-cli 0.171.0', versionStatus: 'unknown' };
    const entered = versionReads;
    await reopen();
    await expect(line).toHaveText('0.171.0 · 새 버전 확인 못 함');
    await expect(rowUpdate).toHaveCount(0);
    expect(versionReads).toBe(entered + 1);
    await shot('unknown', [[1440, 'light']]);
    version = { ...version, updateUnavailable: 'unsupported' };
    await reopen();
    await expect(line).toHaveText('0.171.0');
    await expect(rowUpdate).toHaveCount(0);
    // A CLI too old to connect keeps its one first-step button.
    const usableCodex = codex;
    codex = { ...codex, connected: false, account: undefined, error: 'Codex 0.141.0 or later is required.' };
    version = available;
    await reopen();
    await expect(row).toContainText('업데이트 필요');
    await expect(line).toHaveText('새 버전 0.172.0 있음 · 지금 0.171.0');
    await expect(rowUpdate).toHaveCount(1);
    await expect(rowUpdate).toBeEnabled();
    codex = usableCodex; started = 0; codexStarts = [];
    await reopen();
    await expect(line).toHaveText('새 버전 0.172.0 있음 · 지금 0.171.0');
  }
  await page.getByTestId('settings-dialog').getByRole('button', { name: '진단', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Codex 진단', exact: true })).toBeVisible();
  // Opened notifications hang over the title line; fold them to reach its action, as a person would.
  const rerun = async () => {
    const notifications = page.getByTestId('settings-dialog').getByRole('button', { name: '알림', exact: true });
    if (await notifications.count() && await notifications.getAttribute('aria-expanded') === 'true') await notifications.click();
    await page.getByRole('button', { name: '다시 진단', exact: true }).click();
  };
  const status = page.getByTestId('assistant-cli-version-status'), button = page.getByTestId('assistant-cli-update');
  const capture = async name => { if (screenshots) { await page.mouse.move(0, 999); await page.getByTestId('settings-dialog').screenshot({ path: `tmp/1904/${name}.png` }); } };
  await expect(status).toHaveText('업데이트 있음');
  await status.hover();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('최신 공개 버전 0.172.0');
  await capture('available-1440-light-ko');

  // The run continues on the Host; the screen follows it and re-reads diagnostics once it ends.
  await button.click();
  await expectCliLabel(button, '업데이트 중…');
  await expect(button).toBeDisabled();
  await expect(page.getByTestId('assistant-cli-update-output')).toContainText('Resolved version: 0.172.0');
  await capture('running-1440-light-ko');
  if (screenshots) {
    // Capture only: the owner's main width, the minimum width and the dark theme of the same running state.
    await page.setViewportSize({ width: 1920, height: 1080 }); await capture('running-1920-light-ko');
    await page.setViewportSize({ width: 640, height: 900 });
    expect(await page.locator('.settings-content').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await capture('running-640-light-ko');
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; document.documentElement.style.colorScheme = 'dark'; });
    await capture('running-1440-dark-ko');
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; document.documentElement.style.colorScheme = 'light'; });
  }
  const before = reads;
  version = { version: 'codex-cli 0.172.0', versionStatus: 'current', latestVersion: '0.172.0', latestCheckedAt: 1793590000000 };
  update = { ...update, status: 'succeeded', exitCode: 0, finishedAt: 2, output: update.output + 'Codex CLI 0.172.0 installed successfully.\n' };
  await page.getByRole('button', { name: '알림', exact: true }).click();
  await expect(page.getByTestId('assistant-cli-update-result')).toContainText('업데이트했습니다. 진행 중인 응답이 있으면 끝난 뒤 새 버전을 씁니다.');
  await expect(status).toHaveText('최신 버전');
  expect(reads).toBeGreaterThan(before);
  await expectCliLabel(button, '업데이트');
  // Up to date: the screen does not offer the update (the Host operation and CLI still run it).
  await expect(button).toBeDisabled();
  // The pointer still rests where the enabled button was clicked; enter the trigger again as a person would.
  await page.mouse.move(0, 999);
  await button.locator('..').hover();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('이미 최신 버전입니다.');
  await capture('succeeded-1440-light-ko');

  version = { version: 'codex-cli 0.172.0', versionStatus: 'available', latestVersion: '0.173.0', latestCheckedAt: 1793590000000 };
  await rerun();
  await expect(button).toBeEnabled();
  await button.click();
  // The Host must accept the run before it reports the failure, or the start resets it to running.
  await expectCliLabel(button, '업데이트 중…');
  update = { ...update, status: 'failed', exitCode: 1, finishedAt: 3, output: update.output + 'error: release download failed\n' };
  const result = page.getByTestId('assistant-cli-update-result');
  await expect(result).toContainText('업데이트하지 못했습니다(종료 코드 1).');
  await page.getByText('출력', { exact: true }).click();
  await expect(page.getByTestId('assistant-cli-update-output')).toContainText('release download failed');
  expect(started).toBe(2);
  await capture('failed-1440-light-ko');

  // A failed release check is "couldn't check"; a CLI without its own update command cannot be updated here.
  version = { version: 'codex-cli 0.171.0', versionStatus: 'unknown' };
  await rerun();
  await expect(status).toHaveText('확인하지 못함');
  await expect(button).toBeEnabled();
  await capture('unknown-1440-light-ko');
  version = { ...version, updateUnavailable: 'unsupported' };
  await rerun();
  await expect(button).toBeDisabled();
  await button.locator('..').hover();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('이 CLI 버전에는 업데이트 명령이 없습니다.');
  await capture('unsupported-1440-light-ko');

  // #2415 Copilot: missing → [Install] → [Sign in] → waiting for approval → connected (then [Update] as above).
  const setup = async name => { if (screenshots) { await page.mouse.move(0, 999); await page.getByTestId('settings-dialog').screenshot({ path: `tmp/2415/${name}.png` }); } };
  await page.getByRole('button', { name: '돌아가기: 비서', exact: true }).click();
  // #2724: Copilot is not the default, so it is not checked until opened; then its list row offers the same first step.
  await page.getByRole('button', { name: '다른 AI 연결', exact: true }).click();
  await expect(page.getByTestId('assistant-cli-install')).toHaveCount(0);
  await page.getByRole('button', { name: 'Copilot 모델', exact: true }).click();
  await page.keyboard.press('Escape');
  await expectCliLabel(page.getByTestId('assistant-cli-install'), '설치');
  await setup('list-missing-1440-light-ko');
  await page.getByTestId('settings-dialog').getByRole('button', { name: '진단', exact: true }).nth(1).click();
  await expect(page.getByRole('heading', { name: 'Copilot 진단', exact: true })).toBeVisible();
  const install = page.getByTestId('assistant-cli-install');
  await expectCliLabel(install, '설치');
  await expect(page.getByTestId('assistant-cli-update')).toHaveCount(0);
  // A missing CLI has no version to compare.
  await expect(page.getByTestId('assistant-cli-version-status')).toHaveCount(0);
  // The button appeared where [Diagnostics] was clicked; enter it again as a person would.
  await page.mouse.move(0, 999);
  await install.hover();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('winget install --id GitHub.Copilot --exact --source winget');
  await setup('missing-1440-light-ko');
  if (screenshots) {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; document.documentElement.style.colorScheme = 'dark'; });
    await setup('missing-1440-dark-ko');
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; document.documentElement.style.colorScheme = 'light'; });
  }
  // Without winget the reason is reported and the command to run by hand can be copied.
  await install.click();
  await expectCliLabel(install, '설치 중…');
  await expect(install).toBeDisabled();
  await expect(page.getByTestId('assistant-cli-update-output')).toContainText('GitHub.Copilot');
  await setup('installing-1440-light-ko');
  copilotRun = { ...copilotRun, status: 'failed', exitCode: null, error: 'winget was not found on the Host.', output: '', finishedAt: Date.now() };
  await expect(result).toContainText('설치하지 못했습니다. Host에서 winget을 찾지 못했습니다.');
  await expect(page.getByTestId('assistant-cli-install-command')).toContainText('winget install --id GitHub.Copilot --exact --source winget');
  await setup('install-failed-1440-light-ko');
  await install.click();
  await expectCliLabel(install, '설치 중…');
  const installed = reads;
  copilot = { path: 'C:\\Example\\bin\\copilot.exe', version: '1.0.124', connected: false, account: null, terminalLogin: true, error: 'Authentication required', versionStatus: 'current', latestVersion: '1.0.124', latestCheckedAt: 1793590000000 };
  copilotRun = { ...copilotRun, status: 'succeeded', exitCode: 0, finishedAt: Date.now(), output: copilotRun.output + 'Successfully installed\n' };
  await expect(result).toContainText('Copilot CLI를 설치했습니다.');
  // Found without restarting: the screen re-reads diagnostics, which now ask for a sign-in.
  const login = page.getByTestId('assistant-cli-login');
  await expect(login).toHaveText('로그인');
  expect(reads).toBeGreaterThan(installed);
  await expect(page.getByTestId('assistant-cli-install-command')).toHaveCount(0);
  await expect(page.getByTestId('settings-dialog').getByText('로그인 필요', { exact: true })).toBeVisible();
  await setup('login-required-1440-light-ko');

  await login.click();
  const waiting = page.getByTestId('assistant-cli-login-waiting');
  await expect(waiting).toContainText('장치 코드 입력 대기 중');
  await expect(login).toHaveCount(0);
  await expect(page.getByTestId('assistant-cli-update-output')).toHaveCount(0);
  await expect(page.getByTestId('assistant-cli-device-code')).toBeVisible();
  expect(await page.evaluate(() => window.opened)).toEqual(['https://github.com/login/device']);
  // A person ends the wait; nothing is reported as a failure.
  const notices = await result.count();
  await page.getByTestId('assistant-cli-login-cancel').click();
  await expect(login).toHaveText('로그인');
  await expect(result).toHaveCount(notices);

  await login.click();
  await expect(waiting).toContainText('장치 코드 입력 대기 중');
  const code = page.getByTestId('assistant-cli-device-code');
  await expect(code).toContainText('ABCD-1234');
  await expect(code.getByRole('button', { name: '주소 열기', exact: true })).toBeVisible();
  await expect(code.getByRole('button', { name: '코드 복사', exact: true })).toBeVisible();
  const captureLogin = async state => {
    if (!screenshots) return;
    for (const [width, height, theme] of [[1920, 1080, 'light'], [640, 900, 'dark'], [640, 900, 'light'], [1440, 1000, 'dark'], [1440, 1000, 'light']]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(value => { document.documentElement.dataset.theme = value; document.documentElement.style.colorScheme = value; }, theme);
      expect(await page.locator('.settings-content').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      await setup(state + '-' + width + '-' + theme + '-ko');
    }
  };
  await captureLogin('device-code');
  await code.getByRole('button', { name: '주소 열기' }).click();
  copilotRun = { ...copilotRun, status: 'failed', exitCode: 1, finishedAt: Date.now(), deviceCode: undefined };
  await expect(page.getByTestId('settings-dialog')).toContainText('로그인하지 못했습니다.');
  expect(await page.evaluate(() => window.opened)).toEqual(Array(3).fill('https://github.com/login/device'));
  await captureLogin('login-failed');
  await page.getByRole('button', { name: '터미널에서 로그인' }).click();
  await expect(page.getByText('터미널에서 로그인을 마치고 돌아오면 다시 확인합니다.')).toBeVisible();
  const signedOut = copilot;
  if (screenshots) {
    const settingsDialog = page.getByTestId('settings-dialog');
    copilot = { ...copilot, connected: true, account: undefined, error: undefined };
    await rerun();
    await expect(settingsDialog.getByText('연결됨', { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.mouse.move(0, 899);
    await settingsDialog.screenshot({ path: 'tmp/2971/before-limits-1440-light-ko.png' });
  }
  copilot = { ...copilot, connected: true, account: undefined, error: undefined, copilotAccountUsage: true };
  await rerun();
  await expect(login).toHaveCount(0);
  await expect(page.getByTestId('settings-dialog')).toContainText('37.5% 사용');
  if (screenshots) {
    for (const [width, theme] of [[1440, 'light'], [1440, 'dark'], [640, 'dark']]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(value => { document.documentElement.dataset.theme = value; document.documentElement.style.colorScheme = value; }, theme);
      await page.mouse.move(0, 899);
      await page.getByTestId('settings-dialog').screenshot({ path: `tmp/2971/after-limits-${width}-${theme}-ko.png` });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; document.documentElement.style.colorScheme = 'light'; });
  }
  copilot = { ...signedOut, terminalLogin: undefined };
  await rerun();
  await expect(page.getByTestId('settings-dialog')).toContainText('copilot login');
  await login.click();
  await expect(code).toContainText('ABCD-1234');
  copilot = { path: 'C:\\Example\\bin\\copilot.exe', version: '1.0.124', connected: true, versionStatus: 'current', latestVersion: '1.0.124', latestCheckedAt: 1793590000000 };
  copilotRun = { ...copilotRun, status: 'succeeded', exitCode: 0, finishedAt: Date.now(), deviceCode: undefined };
  await expect(result).toContainText('GitHub Copilot에 로그인했습니다.');
  await expect(code).toHaveCount(0);
  await expect(login).toHaveCount(0);
  await expectCliLabel(page.getByTestId('assistant-cli-update'), '업데이트');
  expect(copilotStarts).toEqual(['install', 'install', 'login', 'login', 'terminal', 'login']);

  // #2714 Codex: missing → [Install] → [Sign in] in the browser or with its device code → the terminal once that failed.
  // Capture only: light and dark at 1440; the rows with the most actions also at the minimum width and the owner's main width.
  const codexShot = async (name, sizes = [[1440, 1000]]) => {
    if (!screenshots) return;
    for (const [width, height] of sizes) for (const theme of width === 1920 ? ['light'] : ['light', 'dark']) {
      await page.setViewportSize({ width, height });
      await page.evaluate(value => { document.documentElement.dataset.theme = value; document.documentElement.style.colorScheme = value; }, theme);
      expect(await page.locator('.settings-content').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      await page.mouse.move(0, height - 1);
      await page.getByTestId('settings-dialog').screenshot({ path: `tmp/2714/${name}-${width}-${theme}-ko.png` });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; document.documentElement.style.colorScheme = 'light'; });
  };
  const everyWidth = [[1920, 1080], [640, 900], [1440, 1000]];
  const dialog = page.getByTestId('settings-dialog'), notice = text => result.filter({ hasText: text });
  const signedIn = codex;
  codex = { path: null, connected: false, error: 'Codex CLI is unavailable on the Host.' };
  version = { version: null, versionStatus: 'unknown', updateUnavailable: 'missing', installable: true };
  update = { provider: 'codex', status: 'idle', output: '' };
  await page.evaluate(() => { window.opened = []; });
  await page.getByRole('button', { name: '돌아가기: 비서', exact: true }).click();
  await dialog.getByRole('button', { name: '진단', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Codex 진단', exact: true })).toBeVisible();
  await rerun();
  await expectCliLabel(install, '설치');
  await expect(page.getByTestId('assistant-cli-update')).toHaveCount(0);
  await page.mouse.move(0, 999);
  await install.hover();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('winget install --id OpenAI.Codex --exact --source winget');
  // Capture only: the earlier Codex update result is still listed here; the picture shows the missing CLI alone.
  if (screenshots) await dialog.getByRole('button', { name: '알림', exact: true }).click();
  if (screenshots) await page.locator('li', { has: notice('업데이트하지 못했습니다(종료 코드 1).') }).getByRole('button', { name: '알림 닫기', exact: true }).click();
  await codexShot('diagnostics-missing');
  // The provider list offers the same first step on the Codex row.
  await page.getByRole('button', { name: '돌아가기: 비서', exact: true }).click();
  await expectCliLabel(install, '설치');
  // The list shows the Copilot result and the failed Codex update above again; once read, the Codex steps start from an empty notification list.
  const bell = dialog.getByRole('button', { name: '알림', exact: true });
  if (await bell.getAttribute('aria-expanded') === 'false') await bell.click();
  for (const text of ['GitHub Copilot에 로그인했습니다.', '업데이트하지 못했습니다(종료 코드 1).']) await page.locator('li', { has: notice(text) }).getByRole('button', { name: '알림 닫기', exact: true }).click();
  await expect(result).toHaveCount(0);
  await codexShot('list-missing');
  await install.click();
  await expectCliLabel(install, '설치 중…');
  // winget passes a blocked connection's own code through (WinINet's cannot-connect here): shown the way people search for it.
  update = { ...update, status: 'failed', exitCode: 0x80072EFD, finishedAt: Date.now() };
  await expect(notice('설치하지 못했습니다(종료 코드 0x80072EFD). 네트워크가 winget이나 GitHub 연결을 막았을 수 있습니다. 계속 실패하면 네트워크 담당자에게 문의하세요.')).toHaveCount(1);
  await expect(page.getByTestId('assistant-cli-install-command')).toContainText('winget install --id OpenAI.Codex --exact --source winget');
  await codexShot('list-install-failed', everyWidth);
  await install.click();
  await expectCliLabel(install, '설치 중…');
  // Found without restarting: the re-read diagnostics ask for a sign-in.
  codex = { path: 'C:\\Example\\bin\\codex.exe', connected: true, account: null, terminalLogin: true };
  version = { version: 'codex-cli 0.179.0', versionStatus: 'current', latestVersion: '0.179.0', latestCheckedAt: 1793590000000 };
  update = { ...update, status: 'succeeded', exitCode: 0, finishedAt: Date.now() };
  await expect(notice('Codex CLI를 설치했습니다.')).toHaveCount(1);
  const device = page.getByTestId('assistant-cli-login-device'), terminalLogin = page.getByTestId('assistant-cli-login-terminal');
  await expect(login).toHaveText('로그인');
  await expect(device).toHaveText('장치 코드로 로그인');
  // The terminal is the alternative only once the sign-in here has failed.
  await expect(terminalLogin).toHaveCount(0);
  await codexShot('list-login-required');

  // The browser sign-in: this screen opens Codex's address once and can open it again; a person can end the wait.
  await login.click();
  await expect(waiting).toContainText('브라우저 로그인 대기 중');
  await expect(page.getByTestId('assistant-cli-device-code')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.opened)).toEqual(['https://auth.openai.com/oauth/authorize?state=example']);
  await codexShot('list-browser-waiting', everyWidth);
  await page.getByTestId('assistant-cli-login-open').click();
  expect(await page.evaluate(() => window.opened)).toEqual(Array(2).fill('https://auth.openai.com/oauth/authorize?state=example'));
  await page.getByTestId('assistant-cli-login-cancel').click();
  await expect(login).toHaveText('로그인');
  await expect(dialog).not.toContainText('로그인하지 못했습니다.');
  await expect(terminalLogin).toHaveCount(0);

  // The device code instead; when it fails, the terminal takes over.
  await device.click();
  await expect(waiting).toContainText('장치 코드 입력 대기 중');
  await expect(code).toContainText('ABCD-12345');
  await expect.poll(() => page.evaluate(() => window.opened.at(-1))).toBe('https://auth.openai.com/codex/device');
  await codexShot('list-device-code');
  update = { ...update, status: 'failed', error: 'Login was not completed', finishedAt: Date.now(), deviceCode: undefined };
  await expect(notice('로그인하지 못했습니다. Login was not completed')).toHaveCount(1);
  await expect(dialog.getByText('로그인하지 못했습니다.', { exact: true })).toBeVisible();
  await expect(terminalLogin).toHaveText('터미널에서 로그인');
  await codexShot('list-login-failed', everyWidth);
  await terminalLogin.click();
  await expect(page.getByRole('heading', { name: 'Codex 진단', exact: true })).toBeVisible();
  await expect(page.getByText('터미널에서 로그인을 마치고 돌아오면 다시 확인합니다.')).toBeVisible();
  await codexShot('diagnostics-terminal', everyWidth);
  // A Host that cannot open a console offers the command to copy.
  codex = { ...codex, terminalLogin: undefined };
  await rerun();
  await expect(dialog.locator('code', { hasText: /^codex login$/ })).toBeVisible();
  codex = signedIn;
  await rerun();
  await expect(login).toHaveCount(0);
  await expectCliLabel(page.getByTestId('assistant-cli-update'), '업데이트');
  expect(codexStarts).toEqual(['update', 'update', 'install', 'install', 'login', 'device', 'terminal']);

  // #2713: the panel line takes the same Codex steps: install, then sign in, then the terminal once that failed.
  codex = { path: null, connected: false, error: 'Codex CLI is unavailable on the Host.' };
  version = { version: null, versionStatus: 'unknown', updateUnavailable: 'missing', installable: true };
  update = { provider: 'codex', status: 'idle', output: '' };
  await closeSettingsDialog(page);
  await page.getByRole('button', { name: /^비서(?: — |$)/ }).first().click();
  const line = page.getByTestId('assistant-panel').getByTestId('assistant-provider-setup');
  await expect(line).toContainText('설치 필요');
  await line.getByTestId('assistant-cli-install').click();
  await expectCliLabel(line.getByTestId('assistant-cli-install'), '설치 중…');
  codex = { path: 'C:\\Example\\bin\\codex.exe', connected: true, account: null, terminalLogin: true };
  version = { version: 'codex-cli 0.179.0', versionStatus: 'current', latestVersion: '0.179.0', latestCheckedAt: 1793590000000 };
  update = { ...update, status: 'succeeded', exitCode: 0, finishedAt: Date.now() };
  await expect(line).toContainText('로그인 필요');
  await expect(line.getByRole('button')).toHaveText(['로그인', '장치 코드로 로그인', '진단']);
  await line.getByTestId('assistant-cli-login').click();
  await expect(line.getByTestId('assistant-cli-login-waiting')).toContainText('브라우저 로그인 대기 중');
  update = { ...update, status: 'failed', error: 'Login was not completed', finishedAt: Date.now() };
  await expect(line.getByTestId('assistant-cli-login-terminal')).toHaveText('터미널에서 로그인');
  await line.getByTestId('assistant-cli-login-terminal').click();
  await expect(line).toContainText('터미널에서 로그인을 마치고 돌아오면 다시 확인합니다.');
  expect(codexStarts.slice(-3)).toEqual(['install', 'login', 'terminal']);

  // #2725: no Copilot CLI that runs ([Install]), VS Code's launcher refused by policy (no step) and a version that did not
  // answer in time: the same state on the panel line and in the Copilot diagnostics it opens. Capture only: 1440, both themes.
  const states = {
    broken: [{ path: 'C:\\Example\\npm\\copilot.cmd', version: null, connected: false, error: 'The CLI on the Host does not run. Install it again.', versionStatus: 'unknown', updateUnavailable: 'broken', installable: true },
      '설치가 손상됨', 'Host의 CLI가 실행되지 않습니다. 다시 설치하세요.'],
    policy: [{ path: 'C:\\Example\\VS Code\\bin\\copilot-shim\\copilot.exe', version: null, connected: false, error: 'GitHub Copilot CLI is turned off by the CopilotCliCommand policy.', versionStatus: 'unknown', updateUnavailable: 'policy' },
      '정책으로 차단됨', '관리자 정책(CopilotCliCommand)이 Copilot CLI 사용을 허용하지 않습니다.'],
    // Only the version check ran out of time; the connection failed on its own.
    slow: [{ path: 'C:\\Example\\bin\\copilot.exe', version: null, connected: false, error: 'Copilot ACP stream closed.', versionStatus: 'unknown', updateUnavailable: 'slow' },
      '응답 지연', 'CLI가 제때 응답하지 않아 버전을 읽지 못했습니다. 다시 진단하세요.'],
  };
  const stateShot = async (name, element) => {
    if (!screenshots) return;
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value; document.documentElement.style.colorScheme = value; }, theme);
      await page.mouse.move(0, 999);
      await element.screenshot({ path: `tmp/2725/${name}-1440-${theme}-ko.png` });
    }
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; document.documentElement.style.colorScheme = 'light'; });
  };
  // As the Host answers: the model list of a provider without a usable CLI fails with its reason.
  await page.route('**/api/assistant/models*', route => route.request().url().includes('provider=copilot') ? route.fulfill({ status: 503, json: { error: copilot.error } }) : route.fallback());
  const panel = page.getByTestId('assistant-panel'), composer = modelMenu(panel), chooseProvider = name => composer.choose('AI 공급자', name);
  for (const [name, [state, label, reason]] of Object.entries(states)) {
    copilot = state;
    // Choosing GitHub Copilot again after another provider checks it again.
    await chooseProvider('Codex');
    await chooseProvider('GitHub Copilot');
    await expect(line).toContainText(label);
    await expect(line.getByTestId('assistant-cli-install')).toHaveCount(name === 'broken' ? 1 : 0);
    await stateShot(`panel-${name}`, panel);
    await line.getByRole('button', { name: '진단', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Copilot 진단', exact: true })).toBeVisible();
    const cli = dialog.getByText(label, { exact: true }).first();
    await expect(cli).toBeVisible();
    await expect(dialog.getByTestId('assistant-cli-install')).toHaveCount(name === 'broken' ? 1 : 0);
    if (name !== 'broken') await expect(dialog.getByTestId('assistant-cli-update')).toBeDisabled();
    await expect(dialog.getByTestId('assistant-cli-version-status')).toHaveCount(0);
    await page.mouse.move(0, 999);
    await cli.hover();
    await expect(page.locator('[data-slot=tooltip-content][data-open]')).toHaveText(reason);
    await stateShot(`diagnostics-${name}`, dialog);
    await closeSettingsDialog(page);
  }

  // #2763: right after an installation or a sign-in the earlier state and its button give way to the check, which ends
  // by itself; a slow first run, one failed read of the run and a terminal sign-in do not leave the earlier state behind.
  const missing = { path: null, version: null, connected: false, error: 'Copilot CLI is unavailable on the Host.', versionStatus: 'unknown', updateUnavailable: 'missing', installable: true };
  const loggedOut = { path: 'C:\\Example\\bin\\copilot.exe', version: '1.0.124', connected: false, account: null, terminalLogin: true, error: 'Authentication required', versionStatus: 'current' };
  const usable = { path: loggedOut.path, version: '1.0.124', connected: true, versionStatus: 'current' };
  const timedOut = { path: null, version: null, connected: false, timedOut: true, error: 'Copilot ACP request timed out.' };
  let readiness, held, release, checks = 0, completeReads = 0, failRead = false;
  // The next answers: the readiness, and the diagnostics when they differ. `hold` keeps every check waiting until `release`.
  const answer = (value, details = value) => { readiness = value; copilot = details; };
  const hold = () => { held = new Promise(resolve => { release = () => { held = undefined; resolve(); }; }); };
  await page.route('**/api/assistant/diagnostics*', async route => {
    const url = route.request().url();
    if (!url.includes('provider=copilot')) return route.fallback();
    if (url.includes('summary=readiness')) checks++;
    else if (!url.includes('summary=')) completeReads++;
    if (held) await held;
    return route.fulfill({ json: { provider: 'copilot', checkedAt: 1793590000000, ...(url.includes('summary=readiness') ? readiness : copilot) } });
  });
  await page.route('**/api/assistant/models*', route => !route.request().url().includes('provider=copilot') ? route.fallback()
    : copilot.connected ? route.fulfill({ json: { provider: 'copilot', updatedAt: Date.now(), models: [{ ...model, model: 'auto', displayName: 'Copilot 자동' }] } }) : route.fulfill({ status: 503, json: { error: readiness.error } }));
  await page.route('**/api/assistant/provider-login*', route => {
    if (!failRead || route.request().method() !== 'GET') return route.fallback();
    failRead = false;
    return route.fulfill({ status: 503, json: { error: 'The Host did not answer.' } });
  });
  const finish = () => { copilotRun = { ...copilotRun, status: 'succeeded', exitCode: 0, finishedAt: Date.now(), deviceCode: undefined }; };
  const checkAgain = async () => { await chooseProvider('Codex'); await chooseProvider('GitHub Copilot'); };
  const back = () => page.evaluate(() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
  const firstRunShot = (name, element) => firstShot(name, element, '2938');
  const firstShot = async (name, element, issue = '2763') => {
    if (!screenshots) return;
    await page.mouse.move(0, 999);
    await expect(page.locator('[data-slot=tooltip-content][data-open]')).toHaveCount(0);
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value; document.documentElement.style.colorScheme = value; }, theme);
      await element.screenshot({ path: `tmp/${issue}/${name}-1440-${theme}-ko.png` });
    }
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; document.documentElement.style.colorScheme = 'light'; });
  };
  copilotRun = { provider: 'copilot', status: 'idle', output: '' };
  answer(missing);
  await checkAgain();
  await line.getByTestId('assistant-cli-install').click();
  await expectCliLabel(line.getByTestId('assistant-cli-install'), '설치 중…');
  hold(); finish();
  await expect(line).toContainText('확인 중…');
  await expect(line.getByRole('button')).toHaveText(['진단']);
  await firstShot('panel-install-checking', panel);
  answer(loggedOut); release();
  await expect(line).toContainText('로그인 필요');
  await line.getByTestId('assistant-cli-login').click();
  await expect(line.getByTestId('assistant-cli-login-waiting')).toBeVisible();
  failRead = true;
  await expect.poll(() => failRead).toBe(false);
  hold(); finish();
  await expect(line).toContainText('로그인 확인 중…');
  await expect(line).not.toContainText('로그인 필요');
  await expect(line.getByRole('button')).toHaveText(['진단']);
  await firstShot('panel-login-checking', panel);
  // The readiness and the model list ran out of time, the diagnostics after them did not: usable, with its models.
  answer(timedOut, usable); release();
  await expect(line).toHaveCount(0);
  await expect(composer.name).toHaveText('Copilot 자동');
  await expect(panel.getByRole('alert')).toHaveCount(0);

  // No answer at all: the reason in the screen's language and [Check again].
  copilotRun = { provider: 'copilot', status: 'idle', output: '' };
  answer(timedOut, { ...timedOut, path: usable.path, version: usable.version });
  await checkAgain();
  await expect(line).toContainText('응답 지연');
  await expect(line.locator('[aria-description]')).toHaveAccessibleDescription('Copilot CLI가 제때 응답하지 않았습니다.');
  await expect(line.getByRole('button')).toHaveText(['다시 확인', '진단']);
  await firstShot('panel-slow', panel);
  hold();
  await line.getByRole('button', { name: '다시 확인', exact: true }).click();
  await expect(line).toContainText('확인 중…');
  answer(usable); release();
  await expect(line).toHaveCount(0);

  // #2938: while the Host gets the CLI ready for its first run, the check says so in place of its usual line. A first run
  // that used up its limit is the answer: the diagnostics do not wait for it again until the person asks.
  const preparing = 'Copilot 처음 실행 준비 중… 몇 분 걸릴 수 있습니다.', firstRunOver = { ...timedOut, updateUnavailable: 'slow' };
  copilotRun = { provider: 'copilot', status: 'idle', output: '', preparing: true };
  hold(); await checkAgain();
  await expect(line).toContainText(preparing);
  await expect(line.getByRole('button')).toHaveText(['진단']);
  await firstRunShot('panel-first-run', panel);
  const complete = completeReads;
  answer(firstRunOver); release();
  await expect(line).toContainText('응답 지연');
  await expect(line.getByRole('button')).toHaveText(['다시 확인', '진단']);
  expect(completeReads).toBe(complete);
  hold();
  await line.getByRole('button', { name: '다시 확인', exact: true }).click();
  await expect(line).toContainText('확인 중…');
  await expect(line).toContainText(preparing);
  copilotRun = { provider: 'copilot', status: 'idle', output: '' };
  answer(usable); release();
  await expect(line).toHaveCount(0);

  // The terminal: coming back checks once at a time, until the account is there.
  copilotRun = { provider: 'copilot', action: 'login', status: 'failed', startedAt: 1, finishedAt: 2, output: '' };
  answer(loggedOut);
  await checkAgain();
  // A sign-in that the CLI's first run kept from starting says why; it does not check the provider again by itself.
  await line.getByTestId('assistant-cli-login').click();
  await expect(line.getByTestId('assistant-cli-login-waiting')).toBeVisible();
  const signInChecks = checks;
  copilotRun = { ...copilotRun, status: 'failed', finishedAt: Date.now(), deviceCode: undefined, firstRunTimedOut: true, error: 'The CLI did not answer in time, so its version could not be read. Run diagnostics again.' };
  await expect(page.getByTestId('assistant-cli-update-result').filter({ hasText: '로그인하지 못했습니다. CLI가 제때 응답하지 않아' })).toBeVisible();
  await expect(line).toContainText('로그인 필요');
  expect(checks).toBe(signInChecks);
  await line.getByTestId('assistant-cli-login-terminal').click();
  await expect(line).toContainText('터미널에서 로그인을 마치고 돌아오면 다시 확인합니다.');
  const seen = checks;
  hold(); await back(); await back();
  await expect(line).toContainText('로그인 확인 중…');
  await back(); release();
  await expect(line).toContainText('로그인 필요');
  expect(checks).toBe(seen + 1);
  answer(usable); await back();
  await expect(line).toHaveCount(0);

  // The same rules in Settings: the provider's row and its diagnostics.
  codex = signedIn;
  version = { version: 'codex-cli 0.179.0', versionStatus: 'current', latestVersion: '0.179.0', latestCheckedAt: 1793590000000 };
  update = { provider: 'codex', status: 'idle', output: '' };
  copilotRun = { provider: 'copilot', status: 'idle', output: '' };
  answer(timedOut, { ...timedOut, path: usable.path, version: usable.version });
  await page.getByRole('button', { name: '설정', exact: true }).click();
  await page.getByRole('navigation', { name: '설정 분류' }).getByRole('button', { name: '비서', exact: true }).click();
  await page.getByRole('button', { name: '다른 AI 연결', exact: true }).click();
  await page.getByRole('button', { name: 'Copilot 모델', exact: true }).click();
  await page.keyboard.press('Escape');
  const again = dialog.getByRole('button', { name: '다시 확인', exact: true });
  await expect(again).toBeVisible();
  await firstShot('list-slow', dialog);
  copilotRun = { provider: 'copilot', status: 'idle', output: '', preparing: true };
  hold();
  await again.click();
  await expect(dialog.getByText(preparing, { exact: true })).toBeVisible();
  await firstRunShot('list-first-run', dialog);
  if (screenshots) {
    await page.setViewportSize({ width: 640, height: 900 });
    await dialog.screenshot({ path: 'tmp/2938/list-first-run-640-light-ko.png' });
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  answer(firstRunOver); release();
  await expect(again).toBeVisible();
  await dialog.getByRole('button', { name: '진단', exact: true }).nth(1).click();
  await expect(dialog.getByText('응답 지연', { exact: true }).first()).toBeVisible();
  hold();
  await dialog.getByRole('button', { name: '돌아가기: 비서' }).click();
  await dialog.getByRole('button', { name: '진단', exact: true }).nth(1).click();
  await expect(dialog.getByText(preparing, { exact: true })).toHaveCount(1);
  await firstRunShot('diagnostics-first-run', dialog);
  copilotRun = { provider: 'copilot', status: 'idle', output: '' };
  release();
  await expect(dialog.getByText('응답 지연', { exact: true }).first()).toBeVisible();
  await dialog.getByRole('button', { name: '돌아가기: 비서' }).click();
  await expect(again).toBeVisible();
  answer(loggedOut);
  await again.click();
  await login.click();
  await expect(waiting).toBeVisible();
  hold(); finish();
  await expect(dialog.getByText('로그인 확인 중…', { exact: true })).toBeVisible();
  await expect(login).toHaveCount(0);
  await firstShot('list-login-checking', dialog);
  release();
  await expect(login).toBeVisible();
  await dialog.getByRole('button', { name: '진단', exact: true }).nth(1).click();
  await login.click();
  await expect(waiting).toBeVisible();
  hold(); finish();
  await expect(dialog.getByText('로그인 확인 중…', { exact: true })).toBeVisible();
  await expect(dialog.getByText('로그인 필요', { exact: true })).toHaveCount(0);
  await expect(login).toHaveCount(0);
  await firstShot('diagnostics-login-checking', dialog);
  answer(loggedOut); release();
  await page.getByRole('button', { name: '터미널에서 로그인' }).click();
  await expect(dialog.getByText('터미널에서 로그인을 마치고 돌아오면 다시 확인합니다.')).toBeVisible();
  answer(usable); await back();
  await expect(dialog.getByText('연결됨', { exact: true })).toBeVisible();
  await expect(login).toHaveCount(0);
  await closeSettingsDialog(page);

  // #2938: the last conversation waits for the same first run. When that used up its limit, only [Check again] reopens it.
  const last = { id: 'first-run', provider: 'copilot', title: '첫 실행 대화', folders: [], createdAt: 1, updatedAt: 1 };
  let resumes = 0, resumed;
  await page.route('**/api/assistant/conversations*', async route => {
    const body = route.request().method() === 'POST' ? route.request().postDataJSON() : undefined;
    if (body?.action !== 'resume') return route.fulfill({ json: route.request().url().includes('id=') ? { ...last, turns: [] } : route.request().url().includes('notice=') ? null : [last] });
    resumes++;
    if (held) await held;
    return resumed ? route.fulfill({ json: resumed }) : route.fulfill({ status: 400, json: { error: timedOut.error, firstRunTimedOut: true } });
  });
  await page.evaluate(([key, id]) => localStorage.setItem(key, id), [brand.storagePrefix + '.assistantConversation.v2', last.id]);
  copilotRun = { provider: 'copilot', status: 'idle', output: '', preparing: true };
  hold();
  await page.reload();
  if (!await panel.isVisible()) await page.keyboard.press('Control+Shift+Y');
  await expect(panel.getByText(preparing, { exact: true })).toBeVisible();
  const checked = checks;
  release();
  await expect(panel.getByText('응답 지연', { exact: true })).toBeVisible();
  await expect(page.getByText('이전 대화를 다시 열지 못했습니다. Copilot CLI가 제때 응답하지 않았습니다.', { exact: true })).toBeVisible();
  await firstRunShot('panel-reopen-slow', page);
  const reopen = panel.getByRole('button', { name: '다시 확인', exact: true });
  await expect(reopen).toBeVisible();
  expect([resumes, checks]).toEqual([1, checked]);
  copilotRun = { provider: 'copilot', status: 'idle', output: '' };
  resumed = { ...last, model: 'auto', reasoningEffort: 'low', permissionMode: 'read-only', turns: [] };
  await reopen.click();
  await expect(reopen).toHaveCount(0);
  // The conversation is open again: its provider can no longer change.
  await composer.open();
  await expect(composer.option('AI 공급자', 'GitHub Copilot')).toBeDisabled();
  await expect(composer.option('AI 공급자', 'Codex')).toBeDisabled();
  await composer.close();
  await expect(panel.getByRole('button', { name: '권한 모드 설정', exact: true })).toHaveText('읽기 전용');
  expect(resumes).toBe(2);
  await page.evaluate(key => localStorage.removeItem(key), brand.storagePrefix + '.assistantConversation.v2');
}
