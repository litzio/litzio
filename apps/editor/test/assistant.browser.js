async (page, { modelMenu, closeSettingsDialog, expect, openPath, openDocument, reloadDocument, assistantFixture, screenshots, brand, waitForExplorerLayout, activeDocument }) => {
  const origin = page.url().split('/').slice(0, 3).join('/');
  const settingsModal = page.getByTestId('settings-dialog');
  // No model or account is used by browser tests; Host lifecycle is covered headlessly.
  let settings = { provider: 'codex', permissionMode: 'opened-folders', model: 'gpt-6.1-sol', reasoningEffort: 'high', responseLanguage: 'ja' };
  const models = [{ id: 'sol', model: 'gpt-6.1-sol', displayName: 'GPT Sol', description: 'General model', defaultReasoningEffort: 'medium', supportedReasoningEfforts: ['medium', 'high'].map(reasoningEffort => ({ reasoningEffort })) },
    { id: 'luna', model: 'gpt-6-luna', displayName: 'GPT Luna', description: 'Fast model', defaultReasoningEffort: 'low', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] }];
  let skillsFail = false, skillsPartial = false, longSkills = false, skillLookups = 0;
  const skill = { displayName: 'Fixture · 문서 안내', name: 'litzio-guide', path: 'C:/assistant/.agents/skills/litzio-guide/SKILL.md', description: 'Explain Litzio documents and assistant tools' };
  await page.route('**/api/assistant/skills*', route => {
    skillLookups++;
    if (skillsFail) return route.fulfill({ status: 503, json: { error: 'Skills unavailable' } });
    return route.fulfill({ json: {
      skills: longSkills ? Array.from({ length: 24 }, (_, index) => ({ ...skill, name: `scroll-skill-${index}`, path: skill.path + index })) : [skill],
      errors: skillsPartial ? [{ path: 'fixture/invalid/SKILL.md', message: 'Missing skill name' }] : [],
    } });
  });
  const copilotOptions = { reasoningEffortSource: 'cli', currentMode: 'agent', modes: [{ id: 'agent', name: 'Agent', description: '' }, { id: 'plan', name: 'Plan', description: '' }] };
  const copilotModels = ['auto', 'copilot-model'].map(id => ({ id, model: id, displayName: id === 'auto' ? 'Auto' : 'Copilot fixture model', description: '', supportedReasoningEfforts: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map(reasoningEffort => ({ reasoningEffort })), defaultReasoningEffort: 'medium' }));
  const settingsWrites = [];
  let settingsGate, modelGate;
  await page.route('**/api/assistant/settings*', async route => {
    if (route.request().method() === 'GET') await settingsGate;
    if (route.request().method() === 'PUT') {
      const next = route.request().postDataJSON(); settingsWrites.push(next);
      settings = next;
    }
    return route.fulfill({ json: settings });
  });
  await page.route('**/api/assistant/models*', async route => { await modelGate; const copilot = route.request().url().includes('provider=copilot') || !route.request().url().includes('provider=') && settings.provider === 'copilot'; return route.fulfill({ json: { provider: copilot ? 'copilot' : 'codex', ...(copilot ? { copilot: copilotOptions } : { fullAccessAllowed: false }), models: copilot ? copilotModels : models, updatedAt: 1793590000000 } }); });
  await page.route('**/api/assistant/environment*', route => route.fulfill({ json: { cwd: 'C:\\Users\\example\\AppData\\Roaming\\litzio\\assistant', instructions: 'C:\\Users\\example\\AppData\\Roaming\\litzio\\assistant\\AGENTS.md', skills: [] } }));
  let diagnosticGate;
  let summaryFail = false, summaryAccount = { type: 'chatgpt', email: 'example@example.invalid', planType: 'plus' }, summaryReads = 0, summaryLimits;
  const diagnosticReply = async route => {
    await diagnosticGate;
    const summary = route.request().url().includes('summary=account-usage');
    if (summary) {
      summaryReads++;
      if (summaryFail) return route.fulfill({ status: 503, json: { error: 'private provider failure must not appear' } });
    }
    return route.fulfill({ json: { provider: 'codex', checkedAt: 1793590000000, path: 'C:\\Codex\\codex.exe', version: 'codex-cli 0.166.0', connected: true,
      account: summary ? summaryAccount : { type: 'chatgpt', email: 'example@example.invalid', planType: 'plus' }, rateLimits: summary && summaryLimits ? summaryLimits : [{ name: 'Codex', windows: [{ usedPercent: 28, windowDurationMins: 300, resetsAt: 1793600000 }, { usedPercent: 12, windowDurationMins: 10080, resetsAt: 1794000000 }] }], mcp: [{ name: 'docs', status: 'connected', authStatus: 'oAuth' }] } });
  };
  await page.route('**/api/assistant/diagnostics*', diagnosticReply);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openPath(page, assistantFixture.document);
  await page.evaluate(prefix => {
    localStorage.setItem(prefix + '.uiLanguage', 'ko');
    localStorage.setItem(prefix + '.theme', 'dark');
    localStorage.removeItem(prefix + '.assistantConversation.v2');
  }, brand.storagePrefix);
  await page.reload();
  let releaseDiagnostics;
  // Official assistant and ordinary unsaved document share the shell.
  const editor = page.locator('.document-scroll[data-active=true] .ProseMirror');
  await editor.locator('p').first().click(); await page.keyboard.press('End'); await page.keyboard.type(' preserved AI draft still editable');
  await page.getByRole('button', { name: '설정', exact: true }).click();
  await page.getByRole('button', { name: '화면 및 언어', exact: true }).click();
  await page.getByTestId('ui-language').selectOption('en'); await page.getByTestId('theme').selectOption('light');
  await closeSettingsDialog(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  // A committed dirty recovery record can outlive Save's asynchronous cleanup.
  // Hold only this session's deletion through reload: Saved must be sufficient
  // to reopen the disk document without presenting its obsolete recovery work.
  await expect.poll(() => page.evaluate(async path => {
    const { recoveryStorage } = await import('/src/recovery-storage.ts');
    return (await recoveryStorage.list()).some(record => record.path === path && record.recoveryText.includes('still editable'));
  }, assistantFixture.document)).toBe(true);
  await page.evaluate(async path => {
    const { recoveryStorage } = await import('/src/recovery-storage.ts');
    const record = (await recoveryStorage.list()).find(record => record.path === path);
    const remove = recoveryStorage.delete;
    recoveryStorage.delete = id => id === record.id ? new Promise(() => {}) : remove(id);
  }, assistantFixture.document);
  await page.getByTestId('save').click();
  await expect(page.getByTestId('status')).toHaveAttribute('data-operation', 'saved');
  const savedDocument = await (await page.request.get(origin + '/api/document?path=' + encodeURIComponent(assistantFixture.document), { headers: { Connection: "close" } })).json();
  expect(savedDocument.source).toContain('still editable');
  await page.reload();
  await expect(editor).toContainText('still editable');
  await expect(page.getByTestId('recovery-prompt')).toHaveCount(0);
  await editor.locator('p').first().click(); await page.keyboard.press('End');
  await page.keyboard.type(' fresh assistant draft');
  // #1107/#1106: leave a real trailing hard break in the unsaved editor.
  // Assistant context remains path-only, independently of Core Save normalization.
  await page.keyboard.press('Shift+Enter');
  expect(await editor.evaluate(el => el.editor.getJSON().content.find(node => node.type === 'paragraph').content.at(-1).type)).toBe('hardBreak');
  const submittedAnswers = [];
  let pasted = 0;
  const pastedPaths = [], pastedData = [];
  const uploadGates = new Map();
  const sent = [], conversations = new Map(), receipts = new Map();
  const severalLines = ['Review the saved document.', 'Summarize the main findings.', 'List any assumptions.', 'Flag missing evidence.', 'Suggest a next step.', 'Keep the summary brief.'].join('\n');
  const acceptedBeforeObservation = 'Accepted before observation';
  const longDraft = [acceptedBeforeObservation, ...Array(6).fill(severalLines)].join('\n');
  let promptReject = true;
  let sendGate, releaseSend, sendReplyGate, releaseSendReply, lostResult;
  let forgottenSubmissions = false, allowNewSend = false;
  let revealLost = false, receiptGate, releaseReceipt, receiptReads = 0;
  const loginChecks = [];
  let selected, sequence = 0, setupMode = 'ready', snapshots = 0, snapshotGate, snapshotGateEntered = 0, answerGate;
  await page.unroute('**/api/assistant/diagnostics*');
  await page.route('**/api/assistant/diagnostics*', async route => {
    await diagnosticGate;
    const url = route.request().url();
    if (url.includes('provider=copilot') && url.includes('summary=account-usage')) {
      summaryReads++;
      return route.fulfill({ json: { provider: 'copilot', checkedAt: Date.now(), copilotLimits: [{ kind: 'chat', remaining: 97.7 }] } });
    }
    if (url.includes('summary=account-usage')) return diagnosticReply(route);
    if (url.includes('provider=copilot')) return route.fulfill({ json: { provider: 'copilot', connected: true } });
    if (setupMode === 'login') loginChecks.push(/[?&]summary=readiness(?:&|$)/.test(url));
    // A missing CLI: readiness cannot say so; the provider's diagnostics do.
    if (setupMode === 'missing' && !url.includes('summary=readiness')) return route.fulfill({ json: { provider: 'codex', path: null, version: null, connected: false, error: 'Codex CLI is unavailable on the Host.', updateUnavailable: 'missing', installable: true } });
    return route.fulfill({ json: { provider: 'codex', connected: setupMode !== 'missing',
      error: setupMode === 'missing' ? 'Codex CLI is unavailable on the Host.' : undefined,
      account: setupMode === 'login' ? null : { type: 'chatgpt' } } });
  });
  await page.route('**/api/assistant/conversations*', async route => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      if (body.action === 'upload-image') {
        expect(body.id, 'The Host must not bind an unsent clipboard image to the current conversation').toBeUndefined();
        expect(body.mime).toBe('image/png');
        expect(body.data.length).toBeGreaterThan(0);
        const path = `C:/assistant/attachments/clipboard-00000000-0000-4000-8000-${String(++pasted).padStart(12, "0")}.png`;
        pastedPaths.push(path); pastedData.push(body.data); await uploadGates.get(pasted);
        return route.fulfill({ json: { path, name: path.split('/').pop(), kind: 'image', pastedImage: true } });
      }
      if (body.action === 'resume') {
        if (!conversations.has(body.id)) return route.fulfill({ status: 404, json: { error: 'Conversation was not found.' } });
        // A loaded Copilot conversation resumes from Host memory on the same connection.
        selected = conversations.get(body.id);
      }
      if (body.action === 'send') {
        if (receipts.get(body.submissionId)?.submission.status === 'accepted' || lostResult?.submission.id === body.submissionId) {
          return route.fulfill({ json: lostResult?.submission.id === body.submissionId ? lostResult : receipts.get(body.submissionId) });
        }
        sent.push(body);
        await sendGate;
        if (body.skills?.length && body.message.endsWith('Keep this rejected skill request')) {
          const result = { submission: { id: body.submissionId, status: 'rejected', error: 'Fixture skill submission rejected' } };
          receipts.set(body.submissionId, result); return route.fulfill({ json: result });
        }
        if (!body.id) { selected = { provider: body.provider ?? settings.provider,
          supportsSteering: (body.provider ?? settings.provider) === 'codex', permissionMode: body.permissionMode ?? settings.permissionMode, id: 'thread-' + (++sequence), title: body.message, folders: body.folders, createdAt: 1793590000000,
          updatedAt: 1793590000000, model: body.model, reasoningEffort: body.reasoningEffort, turns: [] }; conversations.set(selected.id, selected); }
        else { selected = conversations.get(body.id); delete selected.archivedAt; if (!selected.turns.some(turn => turn.status === 'inProgress')) selected.permissionMode = body.permissionMode ?? selected.permissionMode; }
        if (body.message === 'After provider switch') { selected.tokenUsage = { used: 15000, limit: 200000 }; selected.copilotUsage = { cost: { amount: 0.25, currency: 'USD' }, prompt: { totalTokens: 14000, inputTokens: 13995, outputTokens: 5 } }; }
        if (body.message === 'After provider switch') selected.copilot = { ...copilotOptions, reasoningEffortSource: 'config', reasoningEfforts: [] };
        if (body.message === 'Recover supported model') {
          selected.model = body.model; selected.reasoningEffort = 'max';
          selected.copilot = { ...copilotOptions, reasoningEffortSource: 'config', reasoningEfforts: [{ reasoningEffort: 'max' }] };
          if (body.reasoningEffort !== 'max') {
            const result = { submission: { id: body.submissionId, status: 'rejected', conversationId: selected.id, error: 'Invalid Copilot reasoning effort for this session.' }, conversation: selected };
            receipts.set(body.submissionId, result); return route.fulfill({ status: 503, json: { error: 'Fixture rejection response lost' } });
          }
        }
        let turn = selected.turns.find(turn => turn.status === 'inProgress');
        if (!turn) { turn = { id: 'turn-' + sent.length, status: 'inProgress', items: [] }; selected.turns.push(turn); }
        selected.updatedAt = Math.max(...Array.from(conversations.values(), entry => entry.updatedAt)) + 1;
        turn.items.push({ id: 'user-' + sent.length, kind: 'user', userMessageSource: body.message === 'Prompt lost before provider record' && promptReject ? 'host' : 'provider-history', submissionId: body.submissionId, text: body.message, references: [...(body.references ?? []).map(path => ({ path, name: path.split(/[\\/]/).pop(), kind: 'file', ...(pastedPaths.includes(path) ? { pastedImage: true } : {}) })), ...(body.skills ?? []).map(skill => ({ ...skill, kind: 'skill' }))] });
        if (turn.items.length === 1) turn.items.push({ id: 'summary-' + sent.length, kind: 'reasoning', text: 'Checking the document and opened folders.' },
          { id: 'tool-' + sent.length, kind: 'tool', text: 'create_document', status: 'completed', toolResult: { success: true, contentItems: [{ type: 'inputText', text: JSON.stringify({ path: assistantFixture.document, revision: 'fixture-created-revision' }) }] } },
          { id: 'answer-' + sent.length, kind: 'assistant', text: 'Partial answer' });
        else turn.items.push({ id: 'steer-' + sent.length, kind: 'plan', text: body.message ? 'Direction updated: focus on the unsaved paragraph.' : 'File reference received.' });
        selected.tokenUsage = selected.provider === "copilot" ? { used: 15000, limit: 200000 } : { used: 810, limit: 1000 };
      }
      if (body.action === 'answer') { submittedAnswers.push(body); await answerGate; delete selected.userInput; }
      if (body.action === 'interrupt') selected.turns.at(-1).status = 'interrupted';
      if (body.action === 'send') {
        const item = selected.turns.flatMap(turn => turn.items).find(item => item.submissionId === body.submissionId);
        const result = { submission: { id: body.submissionId, status: 'accepted', conversationId: selected.id, itemId: item.id }, conversation: selected };
        if (body.message === acceptedBeforeObservation || body.message === longDraft) result.conversation = { ...selected, turns: selected.turns.map(turn => ({ ...turn, items: turn.items.filter(item => item.submissionId !== body.submissionId) })) };
        receipts.set(body.submissionId, result);
        if (body.message === 'Uncertain first' && !allowNewSend) {
          lostResult = result; receipts.set(body.submissionId, { submission: { id: body.submissionId, status: 'unknown' } });
          return route.fulfill({ status: 503, json: { error: 'Fixture response lost' } });
        }
        const reply = sendReplyGate ? JSON.parse(JSON.stringify(result)) : result;
        await sendReplyGate;
        return route.fulfill({ json: reply });
      }
      return route.fulfill({ json: selected });
    }
    const submissionId = decodeURIComponent((route.request().url().split('?submissionId=')[1] ?? '').split('&')[0]);
    if (submissionId && revealLost && lostResult?.submission.id === submissionId) receipts.set(submissionId, lostResult);
    if (submissionId) {
      const result = receipts.get(submissionId) ?? { submission: { id: submissionId, status: forgottenSubmissions ? 'unknown' : 'pending' } };
      receiptReads++; await receiptGate;
      return route.fulfill({ json: result });
    }
    const id = decodeURIComponent((route.request().url().split('?id=')[1] ?? '').split('&')[0]);
    if (id) { snapshots++; if (snapshotGate) { snapshotGateEntered++; await snapshotGate; } }
    const provider = /[?&]provider=([^&]+)/.exec(route.request().url())?.[1];
    const history = [...conversations.values()].filter(entry => !provider || (entry.provider ?? 'codex') === provider)
      .sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || a.id.localeCompare(b.id));
    return route.fulfill({ json: id ? conversations.get(id) : history.map(({ turns, tokenUsage, ...info }) => info) });
  });
  if (screenshots) await page.screenshot({ path: 'tmp/931-evidence/closed-1440-light-en.png' });
  await editor.locator('p').first().click(); await page.keyboard.press('End');
  await editor.evaluate(element => element.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Process', code: 'KeyY', keyCode: 229, ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true,
  })));
  expect(await page.getByTestId('assistant-panel').isVisible()).toBe(false);
  let releaseSettings;
  settingsGate = new Promise(resolve => { releaseSettings = resolve; });
  await editor.focus();
  await page.keyboard.press('Control+Shift+Y');
  const panel = page.getByTestId('assistant-panel');
  await expect(panel).toBeVisible();
  await expect(panel.getByText('What would you like me to work on?', { exact: true })).toBeVisible();
  await expect(panel.locator('.assistant-welcome')).toContainText('With edit access, documents are edited directly.');
  const message = panel.getByRole('textbox', { name: 'Message assistant' });
  await expect(message).toBeDisabled();
  diagnosticGate = new Promise(resolve => { releaseDiagnostics = resolve; });
  modelGate = diagnosticGate;
  releaseSettings(); settingsGate = undefined;
  try { await expect(message).toBeEnabled(); }
  finally { releaseDiagnostics(); diagnosticGate = undefined; modelGate = undefined; }
  expect(await message.evaluate(element => document.activeElement === element), 'First open focuses the enabled assistant input').toBe(true);
  await page.keyboard.type('Assistant keyboard input');
  expect(await message.inputValue(), 'Typing after opening goes to the assistant').toBe('Assistant keyboard input');
  expect(await editor.textContent()).not.toContain('Assistant keyboard input');
  const composerHeight = async (input = message) => (await input.boundingBox()).height;
  const minimumComposerHeight = await composerHeight();
  expect(minimumComposerHeight).toBe(80);
  const captureComposer = async name => {
    await page.screenshot({ path: `tmp/2022-composer/${name}.png`,
      mask: [page.locator('.activity-bar-status'), page.locator('.document-location'), page.locator('.sidebar-folder-header')] });
  };
  if (screenshots) await captureComposer('one-line-1440-light');
  const oneLine = await message.boundingBox();
  const transcriptBeforeGrowth = await panel.locator('.assistant-transcript').boundingBox();
  await message.press('Shift+Enter');
  await expect(message).toHaveValue('Assistant keyboard input\n');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await page.evaluate(text => navigator.clipboard.writeText(text), severalLines);
  await message.press('ControlOrMeta+v');
  await expect(message).toHaveValue(`Assistant keyboard input\n${severalLines}`);
  if (screenshots) await captureComposer('multiline-1440-light');
  const multiline = await message.boundingBox();
  expect(multiline.height).toBeGreaterThan(minimumComposerHeight);
  expect(multiline.y + multiline.height).toBeCloseTo(oneLine.y + oneLine.height, 0);
  expect((await panel.locator('.assistant-transcript').boundingBox()).height).toBeLessThan(transcriptBeforeGrowth.height);
  await expect(message).toHaveCSS('resize', 'none');
  await message.fill(longDraft);
  const maximum = Math.max(180, (await panel.boundingBox()).height * 0.4);
  expect(await composerHeight()).toBeCloseTo(maximum, 0);
  await message.press('ControlOrMeta+Home');
  await message.hover();
  await page.mouse.wheel(0, 120);
  await expect.poll(() => message.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  if (screenshots) {
    await captureComposer('max-1440-light');
    const html = page.locator('html');
    await html.evaluate(element => { element.dataset.theme = 'dark'; });
    await captureComposer('max-1440-dark');
    await html.evaluate(element => { element.dataset.theme = 'light'; });
    await page.setViewportSize({ width: 1920, height: 1080 });
    await captureComposer('max-1920-light');
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  await page.setViewportSize({ width: 1440, height: 480 });
  expect(await composerHeight()).toBeCloseTo(180, 0);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await message.fill('');
  expect(await composerHeight()).toBe(minimumComposerHeight);
  // At intermediate widths the assistant remains modal; closing restores the center.
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 1000 });
    await panel.getByRole('button', { name: 'Close assistant', exact: true }).click();
    await expect(page.locator('.notification-center')).toBeVisible();
    if (screenshots) await page.screenshot({ path: `tmp/970-assistant-${width}-closed.png` });
    await page.getByRole('button', { name: /^Assistant(?: — |$)/ }).click();
    await expect(message).toBeEnabled();
    if (width === 1024) await expect(page.locator('.notification-center')).toBeHidden();
    if (screenshots) await page.screenshot({ path: `tmp/970-assistant-${width}-open.png` });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  const composer = modelMenu(panel);
  await expect(composer.name).toHaveText('GPT Sol');
  await expect(composer.effort).toHaveText('high');
  // The menu keeps its opaque surface and boundary (#1124). Read the borderless
  // trigger over its panel in sRGB, including the open trigger's stronger tint.
  const assertChoiceContrast = async () => {
    const values = await page.locator('.assistant-controls button:not(:disabled), .assistant-choices, .assistant-choices [role^=menuitem]:not([data-disabled])').evaluateAll(nodes => nodes.map(node => {
      const style = getComputedStyle(node);
      const trigger = node.matches('.assistant-controls button');
      let surface = trigger ? node.parentElement : node;
      while (getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)' && surface.parentElement) surface = surface.parentElement;
      const ctx = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
      const rgba = (...colors) => {
        ctx.clearRect(0, 0, 1, 1);
        for (const color of colors) {
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, 1, 1);
        }
        return [...ctx.getImageData(0, 0, 1, 1).data];
      };
      const base = getComputedStyle(surface).backgroundColor;
      const background = trigger ? rgba(base, style.backgroundColor) : rgba(base);
      const lum = value => value.slice(0, 3).map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
      const ratio = (a, b) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05);
      return { trigger, menu: node.matches('.assistant-choices'), edge: rgba(style.borderColor)[3],
        boundary: ratio(rgba(style.borderColor), background), text: ratio(rgba(style.color), background), border: parseFloat(style.borderWidth), alpha: background[3] };
    }));
    expect(values.some(value => value.trigger)).toBe(true);
    expect(values.some(value => value.menu)).toBe(true);
    for (const value of values) {
      if (value.trigger) {
        expect(value.edge).toBe(0);
      }
      if (value.menu) {
        expect(value.border).toBeGreaterThanOrEqual(1);
        expect(value.boundary, JSON.stringify(value)).toBeGreaterThanOrEqual(3);
      }
      expect(value.alpha).toBe(255);
      expect(value.text).toBeGreaterThanOrEqual(4.5);
    }
  };
  await composer.open();
  await expect(composer.group('AI provider').getByRole('menuitemradio')).toHaveText(['GitHub Copilot', 'Codex', 'Ollama']);
  await composer.close();
  await panel.getByRole('button', {name: 'Close assistant', exact: true}).click();
  await page.getByRole('button', {name: 'Settings', exact: true}).click();
  await page.getByRole('navigation', {name: 'Settings categories'}).getByRole('button', {name: 'Assistant', exact: true}).click();
  await closeSettingsDialog(page);
  await page.getByRole('button', {name: /^Assistant(?: — |$)/}).click();
  await expect(message).toBeEnabled();
  const defaultWrites = settingsWrites.length;
  await composer.open();
  await composer.option('AI provider', 'GitHub Copilot').click();
  await expect(composer.name).toHaveText('Auto');
  await expect(composer.option('AI provider', 'Codex')).toBeEnabled();
  await composer.close();
  await panel.getByRole('button', {name: 'New conversation', exact: true}).click();
  await expect(composer.button).toHaveAccessibleDescription(/^Codex · GPT Sol · /);
  await expect(composer.button.locator('.provider-icon')).toHaveAttribute('data-provider', 'codex');
  await expect(composer.name).toHaveText('GPT Sol');

  await panel.getByRole('button', {name: 'Permission mode settings', exact: true}).click();
  await expect(page.getByRole('menuitem', {name: 'Full access', exact: true})).toBeDisabled();
  await page.getByRole('menuitem', {name: 'Read-only', exact: true}).click();
  await expect(panel.getByRole('button', {name: 'Permission mode settings', exact: true})).toHaveText('Read-only');
  expect(settingsWrites.length).toBe(defaultWrites);
  const permissionButton = panel.getByRole('button', {name: 'Permission mode settings', exact: true});
  // Finish the menu's close/focus handoff before starting another keyboard interaction.
  // Linux CI reached the forced focus 14ms after selecting an item, then Tab 4ms later.
  await expect(page.getByRole('menu', {name: 'Permission mode', exact: true})).toHaveCount(0);
  await expect(permissionButton).toBeFocused();
  await composer.button.focus();
  await page.keyboard.press('Tab');
  try {
    await expect(permissionButton).toBeFocused();
    await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('Favorite folders only allows edits in the favorite folders opened in the explorer and network access');
    await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('Provider requests beyond these defaults ask for approval');
    await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('Document edits apply directly; supported changes can be viewed and undone.');
    await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('Your organization does not allow Full access');
  } catch (error) {
    // Capture only on failure; keep the original assertion and its timeout.
    const state = await permissionButton.evaluate(button => {
      const describe = element => element && ({
        tag: element.tagName,
        attributes: Object.fromEntries([...element.attributes].map(attribute => [attribute.name, attribute.value])),
        text: element.textContent,
      });
      return {
        activeElement: describe(document.activeElement),
        permissionButton: describe(button),
        popups: [...document.querySelectorAll('[data-slot=tooltip-content], [role=menu]')].map(describe),
      };
    }).catch(diagnosticError => ({ diagnosticError: String(diagnosticError) }));
    error.message += '\nPermission tooltip failure state: ' + JSON.stringify(state);
    throw error;
  }
  if (screenshots) await panel.screenshot({ path: 'tmp/1416-permission-tooltip.png' });
  await message.focus();


  await expect(panel.getByRole('button', { name: 'Response language', exact: true })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Model settings', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu', {name: /^(Model settings|모델 설정)$/})).toBeVisible();
  await expect(composer.option('Model', 'GPT Sol')).toHaveAttribute('aria-checked', 'true');
  await assertChoiceContrast();
  // #3025: Down walks every group from the first choice, Left and Right move inside a line of segments, and choosing keeps the menu open.
  await page.keyboard.press('Home');
  await expect(composer.option('AI provider', 'GitHub Copilot')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(composer.option('AI provider', 'Codex')).toBeFocused();
  for (const [group, name] of [['AI provider', 'Ollama'], ['Model', 'GPT Sol'], ['Model', 'GPT Luna'], ['Reasoning effort', 'medium']]) {
    await page.keyboard.press('ArrowDown');
    await expect(composer.option(group, name)).toBeFocused();
  }
  await page.keyboard.press('Enter');
  await expect(composer.effort).toHaveText('medium');
  // #3061: the title line names the focused step before it is chosen, and the pointed one.
  const effortShown = composer.group('Reasoning effort').locator('.assistant-scale-value');
  await expect(effortShown).toHaveText('medium');
  await page.keyboard.press('ArrowRight');
  await expect(effortShown).toHaveText('high');
  await expect(composer.effort).toHaveText('medium');
  await page.keyboard.press('Enter');
  await expect(composer.effort).toHaveText('high');
  await composer.option('Reasoning effort', 'medium').hover();
  await expect(effortShown).toHaveText('medium');
  // Off the menu, the chosen name returns and the help closes; an open help would take the first Escape.
  await page.mouse.move(0, 0);
  await expect(effortShown).toHaveText('high');
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toHaveCount(0);
  await expect(composer.menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(composer.button).toBeFocused();
  const initialWidth = await panel.evaluate(element => element.getBoundingClientRect().width);
  const resize = panel.getByRole('separator'); await resize.focus(); await page.keyboard.press('ArrowLeft');
  await expect(resize).toHaveAttribute('aria-valuenow', String(Math.min(560, initialWidth + 20)));
  const wide = await panel.evaluate(element => element.getBoundingClientRect().width);
  expect(wide).toBe(Math.min(560, initialWidth + 20));
  const notification = page.locator('.notification-center');
  for (const expanded of [false, true]) {
    const bell = notification.locator(':scope > button');
    if (await bell.getAttribute('aria-expanded') !== String(expanded)) await bell.click();
    if (screenshots) await page.screenshot({ path: `tmp/970-assistant-1440-${expanded ? 'list' : 'bell'}.png` });
    await expect(bell).toHaveAttribute('aria-expanded', String(expanded));
    await expect(notification.locator('ul')).toBeVisible({ visible: expanded });
  }
  await notification.locator(':scope > button').click();
  await panel.getByRole('button', { name: 'Close assistant', exact: true }).click();
  await openDocument(page, assistantFixture.document);
  const referenceRow = page.getByTestId('sidebar').getByRole('treeitem').filter({ hasText: 'document.md' });
  await referenceRow.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Add to chat', exact: true }).click();
  const draftChips = panel.locator('.assistant-composer .assistant-reference, .assistant-composer .assistant-image-preview');
  const draftImages = panel.locator('.assistant-composer .assistant-image-preview');
  const assertDraftNames = async (korean = false) => {
    await expect(panel.locator('.assistant-composer .assistant-reference')).toHaveText(['document.md']);
    for (let n = 1; n <= 3; n++) {
      await expect(draftImages.nth(n - 1).getByRole('img')).toHaveAttribute('alt', `${korean ? '이미지' : 'Image'} ${n}`);
      await expect(draftImages.nth(n - 1).getByRole('button')).toHaveAccessibleName(korean ? `이미지 ${n} 제거` : `Remove image ${n}`);
    }
  };
  await expect(draftChips).toHaveCount(1);
  let fileLookups = 0;
  const noFileSearch = route => { fileLookups++; return route.fulfill({ json: { entries: [] } }); };
  await page.route('**/api/folder?*', noFileSearch);
  await message.click(); await page.keyboard.type('@document', { delay: 60 });
  await expect(panel.getByRole('listbox')).toHaveCount(0);
  await expect(message).toHaveValue('@document');
  await message.fill('');
  expect(fileLookups).toBe(0);
  await page.unroute('**/api/folder?*', noFileSearch);
  await referenceRow.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Add to chat', exact: true }).click();
  await expect(draftChips).toHaveCount(1);
  await draftChips.getByRole('button').click();
  await expect(draftChips).toHaveCount(0);
  // #1811: the composer picker lists the opened folders only and attaches the explorer's chip.
  await panel.getByRole('button', { name: 'Add file', exact: true }).click();
  const filePicker = page.getByRole('dialog', { name: 'Add file', exact: true });
  await expect(filePicker.locator('.folder-picker-place')).toHaveCount(1);
  const pickedFile = filePicker.getByRole('option', { name: 'document.md', exact: true });
  await pickedFile.click();
  await expect(pickedFile).toHaveAttribute('aria-selected', 'true');
  // Returning to the window refreshes the Explorer and redraws the app with the same folders.
  // The open picker must keep its rows: reading the listing again empties the list under the
  // pointer and disables Select until the answer arrives. A headless page gets no window
  // activation of its own, so dispatch the event that returning to the window delivers.
  const pickedRow = await pickedFile.elementHandle();
  const pickerReads = [];
  const folderRead = message => message.url().split('?')[0].endsWith('/api/folder');
  const explorerRead = message => folderRead(message) && /[?&]background=1(?:&|$)/.test(message.url());
  const notePickerRead = request => { if (folderRead(request) && !explorerRead(request)) pickerReads.push(request.url()); };
  page.on('request', notePickerRead);
  const explorerRefresh = page.waitForResponse(explorerRead);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await (await explorerRefresh).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  page.off('request', notePickerRead);
  expect(await pickedRow.evaluate(row => row.isConnected), 'Redrawing the app replaced the rows of the open file picker').toBe(true);
  expect(pickerReads, 'Redrawing the app read the open file picker again').toEqual([]);
  await pickedRow.dispose();
  await filePicker.getByTestId('folder-open').click();
  await expect(filePicker).toHaveCount(0);
  await expect(draftChips).toHaveText(['document.md']);
  await expect(message).toBeFocused();
  await draftChips.getByRole('button').click();
  await expect(draftChips).toHaveCount(0);
  await referenceRow.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Add to chat', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Send message', exact: true })).toBeEnabled();
  await panel.getByRole('button', { name: 'Close assistant', exact: true }).click();
  await expect(referenceRow).toBeFocused();
  await editor.locator('p').first().click();
  await page.keyboard.press('Control+Shift+Y');
  await expect(message).toBeEnabled();

  await message.click(); await message.fill('/zzz');
  await expectSteadyLayout(panel.locator('.assistant-slash'), () => message.fill('/문서'));
  const skillOptions = panel.getByRole('listbox', { name: 'Commands and skills' });
  await expect(skillOptions.getByRole('option')).toContainText('/' + skill.name);
  await expect(panel.locator('.assistant-slash-description')).toHaveText(skill.description);
  await expect(skillOptions.getByRole('option')).toContainText(skill.displayName);
  if (screenshots) await page.screenshot({ path: 'docs/design/assets/assistant-skills-1047/list-1440-light-en.png' });
  const sendsBeforeSkillKeys = sent.length;
  await message.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(message).toHaveValue('/문서');
  await message.press('Shift+Enter');
  await expect(message).toHaveValue('/문서\n');
  await message.fill('/missing-skill');
  await expect(skillOptions.getByText('No matching skills.')).toBeVisible();
  await message.press('Enter');
  await expect(message).toHaveValue('/missing-skill');
  expect(sent).toHaveLength(sendsBeforeSkillKeys);
  await message.fill('/문서');
  await expect(skillOptions.getByRole('option')).toBeVisible();
  await message.press('Enter');
  await expect(message).toHaveValue('$litzio-guide ');
  await expect(draftChips).toHaveCount(2);
  if (screenshots) await page.screenshot({ path: 'docs/design/assets/assistant-skills-1047/chip-1440-light-en.png' });
  await draftChips.filter({ hasText: '$litzio-guide' }).getByRole('button').click();
  await expect(draftChips).toHaveCount(1);
  await expect(message).not.toHaveValue(/\$litzio-guide/);
  await message.click(); await message.press('ControlOrMeta+A'); await message.press('Backspace'); skillsFail = true;
  await page.keyboard.type('/');
  await expect(message).toHaveAccessibleDescription('Could not load some skills. Skills unavailable');
  await expect(panel.getByRole('alert').filter({hasText:'Skills unavailable'})).toBeVisible();
  await expect(skillOptions).toBeHidden();
  await message.evaluate(node => node.setSelectionRange(0, 0));
  await message.press('ArrowDown');
  await expect.poll(() => message.evaluate(node => node.selectionStart)).toBe(1);
  await message.press('Enter');
  await expect(message).toHaveValue('/');
  expect(sent).toHaveLength(sendsBeforeSkillKeys);
  await message.press('Escape'); skillsFail = false;
  skillsPartial = true;
  await message.fill(''); await page.keyboard.type('/lit');
  await expect(message).toHaveAccessibleDescription('Could not load some skills. fixture/invalid/SKILL.md: Missing skill name');
  await expect(skillOptions.getByRole('option')).toBeVisible();
  await skillOptions.getByRole('option').click();
  await expect(message).not.toHaveAccessibleDescription(/Missing skill name/);
  skillsPartial = false;
  await message.click(); await message.press('ControlOrMeta+A'); await message.press('Backspace');
  await page.keyboard.type('What changed in the current document?', { delay: 30 });
  await expect(draftChips).toHaveCount(1);
  const pasteImages = async (count = 1, start = 0, composer = message) => composer.evaluate((element, { count, start }) => {
    const data = new DataTransfer();
    data.setData('text/plain', 'screenshot companion text');
    for (let n = 0; n < count; n++) {
      const canvas = document.createElement('canvas'); canvas.width = 120; canvas.height = 80;
      const context = canvas.getContext('2d');
      context.fillStyle = ['#315fd4', '#875717', '#315f38'][(n + start) % 3]; context.fillRect(0, 0, 120, 80);
      context.fillStyle = '#ffffff'; context.font = 'bold 48px sans-serif'; context.fillText(String(n + start + 1), 45, 58);
      const bytes = Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), c => c.charCodeAt(0));
      data.items.add(new File([bytes], 'image.png', { type: 'image/png' }));
    }
    const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  }, { count, start });
  expect(await pasteImages()).toBe(true);
  await expect(draftChips).toHaveCount(2);
  await panel.getByRole('button', { name: 'Remove image 1', exact: true }).click();
  await expect(draftChips).toHaveCount(1);
  // Hold each response explicitly: typing spaces the pastes like ordinary human input,
  // while response gates (rather than a fixed sleep) guarantee overlapping uploads.
  const beforeUploads = pasted;
  let releaseFirstUpload, releaseNextUpload;
  uploadGates.set(beforeUploads + 1, new Promise(resolve => { releaseFirstUpload = resolve; }));
  uploadGates.set(beforeUploads + 2, new Promise(resolve => { releaseNextUpload = resolve; }));
  expect(await pasteImages()).toBe(true);
  await expect.poll(() => pasted).toBe(beforeUploads + 1);
  await expect(panel.getByRole('status').filter({ hasText: 'Uploading images…' })).toBeVisible();
  await message.press('End'); await page.keyboard.type(' note', { delay: 160 });
  expect(await pasteImages(2, 1)).toBe(true);
  const sendDuringUpload = panel.getByRole('button', { name: 'Send message', exact: true });
  await expect(sendDuringUpload).toBeDisabled();
  await message.press('Enter');
  expect(sent).toHaveLength(0);
  releaseFirstUpload();
  await expect.poll(() => pasted, 'the later paste must be uploaded after the held first response').toBe(beforeUploads + 2);
  await expect(draftChips).toHaveCount(2);
  await expect(panel.getByRole('status').filter({ hasText: 'Uploading images…' })).toBeVisible();
  if (screenshots) await panel.screenshot({ path: 'tmp/1589-uploading-with-image.png' });
  await expect(sendDuringUpload).toBeDisabled();
  await message.press('Enter');
  expect(sent).toHaveLength(0);
  await message.fill('What changed in the current document?');
  releaseNextUpload();
  await expect(draftChips).toHaveCount(4);
  await expect(sendDuringUpload).toBeEnabled();
  await assertDraftNames();
  await expect(panel.getByRole('status').filter({ hasText: 'Uploading images…' })).toHaveCount(0);
  await expect(draftChips.locator('img')).toHaveCount(3);
  expect(await draftChips.locator('img').evaluateAll(images => images.map(image => image.getAttribute('src')))).toEqual(pastedData.slice(1).map(data => `data:image/png;base64,${data}`));
  await expect.poll(() => draftChips.locator('img').evaluateAll(images => images.every(image => image.complete && image.naturalWidth > 0))).toBe(true);
  const assertChipFlow = async () => {
    const rows = await panel.locator('.assistant-composer .assistant-references, .assistant-composer .assistant-image-previews').evaluateAll(lists => lists.map(list => ({
      right: list.getBoundingClientRect().right, gap: parseFloat(getComputedStyle(list).gap),
      chips: [...list.children].map(chip => { const box = chip.getBoundingClientRect(); return { left: box.left, right: box.right, top: box.top, width: box.width }; }),
    })));
    for (const geometry of rows) for (let n = 1; n < geometry.chips.length; n++) {
      const previous = geometry.chips[n - 1], next = geometry.chips[n];
      expect(next.right).toBeLessThanOrEqual(geometry.right + 1);
      if (next.top > previous.top) expect(previous.right + geometry.gap + next.width).toBeGreaterThan(geometry.right);
      else expect(next.left).toBeGreaterThanOrEqual(previous.right);
    }
    const imageRow = rows.at(-1);
    expect(imageRow.chips.some((chip, n, chips) => n > 0 && chip.top === chips[n - 1].top)).toBe(true);
    for (const box of await draftImages.evaluateAll(images => images.map(image => { const box = image.getBoundingClientRect(); return { width: box.width, height: box.height }; }))) {
      expect(box.width).toBeGreaterThanOrEqual(56); expect(box.width).toBeLessThanOrEqual(72); expect(box.height).toBe(box.width);
    }
  };
  await assertChipFlow();
  const fileRow = await panel.locator('.assistant-composer .assistant-references').boundingBox();
  const imageRow = await panel.locator('.assistant-composer .assistant-image-previews').boundingBox();
  expect(fileRow.y + fileRow.height).toBeLessThanOrEqual(imageRow.y);
  await draftImages.first().focus();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toHaveText('Image 1');
  await message.focus(); await draftImages.nth(1).hover();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toHaveText('Image 2');
  await message.hover(); await message.focus();
  const submittedImagePaths = pastedPaths.slice(1);
  // Enough thumbnails to exceed the supported panel width; remove only the extras afterward.
  expect(await pasteImages(3, 3)).toBe(true);
  await expect(draftImages).toHaveCount(6);
  expect(new Set(await draftImages.evaluateAll(images => images.map(image => image.getBoundingClientRect().top))).size).toBeGreaterThan(1);
  await assertChipFlow();
  for (let n = 6; n >= 4; n--) await panel.getByRole('button', { name: `Remove image ${n}`, exact: true }).click();
  await expect(draftChips).toHaveCount(4);
  await assertDraftNames();
  await expect(message).toHaveValue('What changed in the current document?');
  expect(await message.evaluate(element => {
    const data = new DataTransfer(); data.setData('text/plain', 'plain text');
    const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    element.dispatchEvent(event); return event.defaultPrevented;
  })).toBe(false);
  if (screenshots) {
    for (const theme of ['light', 'dark']) {
      await page.getByRole('button', { name: /^(Settings|설정)$/, exact: true }).click();
      await page.getByTestId('ui-language').selectOption('ko'); await page.getByTestId('theme').selectOption(theme);
      await closeSettingsDialog(page);
      await panel.locator('textarea').focus();
      await assertDraftNames(true);
      await assertChipFlow();
      await page.screenshot({ path: `tmp/1589-${theme}-1440-ko.png`, mask: [page.locator(".activity-bar-status")] });
    }
    await page.setViewportSize({ width:640,height:900 });
    await assertChipFlow();
    await page.screenshot({ path:'tmp/1589-dark-640-ko.png' });
    await page.setViewportSize({ width:1440,height:1000 });
    await page.getByRole('button', { name:'설정',exact:true }).click();
    await page.getByTestId('ui-language').selectOption('en'); await page.getByTestId('theme').selectOption('light');
    await closeSettingsDialog(page);
  }
  sendGate = new Promise(resolve => { releaseSend = resolve; });
  sendReplyGate = new Promise(resolve => { releaseSendReply = resolve; });
  await panel.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(panel.getByRole('group', { name: 'Your message', exact: true })).toContainText('What changed in the current document?');
  await expect(message).toHaveValue('');
  await expect(draftChips).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Send message', exact: true })).toBeDisabled();
  await message.fill('New draft during send');
  // #1424: a hidden first send is recovered by the same receipt observer, never resent.
  // The conversations' status is on the Activity bar Assistant item; outside full screen the title-strip button only opens the panel.
  const statusTrigger = page.getByRole('button', { name: 'Assistant', exact: true });
  const statusItem = page.getByTestId('activity-bar').locator('[data-activity-id="assistant"]');
  const beforeHiddenSend = snapshots;
  await panel.getByRole('button', { name: 'Close assistant', exact: true }).click();
  await expect(statusItem).toHaveAccessibleName('Expand Assistant roster — Working…');
  releaseSend(); sendGate = undefined;
  await expect.poll(() => snapshots).toBeGreaterThan(beforeHiddenSend);
  expect(sent.length).toBe(1);
  await statusTrigger.click();
  // Provider observation/query wins the race with the POST response, even on the first conversation.
  await expect(panel.getByText('Partial answer', { exact: true })).toBeVisible();
  await expect(panel.getByRole('group', { name: 'Your message', exact: true })).toHaveCount(1);
  await panel.getByRole('button', { name: 'Close assistant', exact: true }).click();
  await page.getByRole('button', { name: /^Assistant(?: — |$)/ }).click();
  await expect(message).toBeEnabled();
  await expect(message).toHaveValue('New draft during send');
  selected.turns[0].items.find(item => item.kind === 'assistant').text += ' with newer output';
  await expect(panel.locator('.assistant-markdown')).toContainText('with newer output');
  await panel.evaluate(el => { window.postRewound = false; window.postObserver = new MutationObserver(() => {
    if (el.querySelector('.assistant-markdown')?.textContent.trim() === 'Partial answer') window.postRewound = true;
  }); window.postObserver.observe(el, {subtree:true,childList:true,characterData:true}); });
  const firstPostReply = page.waitForResponse(response => response.request().method() === 'POST' && response.request().postDataJSON()?.action === 'send');
  releaseSendReply(); sendReplyGate = undefined;
  await (await firstPostReply).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await page.evaluate(() => window.postRewound)).toBe(false);
  await page.evaluate(() => window.postObserver.disconnect());
  await expect(message).toHaveValue('New draft during send');
  await message.fill('');
  await expect(panel.locator('[data-kind=tool]').filter({ hasText: 'create_document' })).toHaveAttribute('data-status', 'completed');
  expect(sent[0].skills).toEqual([]);
  expect(sent[0].message).toBe('What changed in the current document?');
  expect(sent[0].document).toEqual({ path: assistantFixture.document });
  // #1811: the file name stays visible beside the saved-version state; its reason is a focus tooltip.
  await expect(panel.locator('.assistant-context-file > span').first()).toHaveText('document.md');
  const savedVersion = panel.locator('.assistant-context').getByRole('status').filter({ hasText: 'Saved version' });
  await savedVersion.focus();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('Unsaved changes are not included.');
  await expect(panel).not.toContainText('paragraph edit cannot round-trip');
  // Undo the trailing-break input before later Save checks; native End/Backspace differs by browser.
  await editor.focus(); await page.keyboard.press('ControlOrMeta+z');
  await message.focus();
  expect(sent[0].responseLanguage).toBeUndefined();
  expect(sent[0].references).toEqual([assistantFixture.document, ...submittedImagePaths]);
  await expect(panel.locator('.assistant-user .assistant-reference')).toHaveCount(4);
  await expect(panel.locator('.assistant-user .assistant-reference')).toHaveText(['document.md', 'Image 1', 'Image 2', 'Image 3']);
  await expect(panel.locator('.assistant-user .assistant-reference img')).toHaveCount(3);
  await expect(draftChips).toHaveCount(0);
  await expect(composer.button).toBeDisabled();
  // #1811: while everything is locked the choice is a named keyboard stop whose tooltip gives the reason.
  const lockedModel = panel.locator('span[tabindex="0"]').and(panel.getByLabel('Model settings', { exact: true }));
  for (let tab = 0; tab < 4 && !await lockedModel.evaluate(element => element === document.activeElement); tab++) await page.keyboard.press('Tab');
  await expect(lockedModel).toBeFocused();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('Wait for the assistant response to finish.');
  await message.focus();
  expect(sent.at(-1).provider).toBe('codex'); expect(sent.at(-1).permissionMode).toBe('read-only');
  expect(settings.permissionMode).toBe('opened-folders');
  selected.turns[0].items.find(item => item.kind === 'assistant').text = 'The unsaved paragraph adds a clear qualification. Check the stated conditions before using the conclusion.';
  await expect(panel.getByText('The unsaved paragraph adds a clear qualification.', { exact: false })).toBeVisible();
  // #1108: long lists expose scroll loss across unrelated shell renders/snapshots.
  const checkPickerScroll = async (trigger, list) => {
    await message.click(); await page.keyboard.type(trigger, { delay: 60 });
    await expect(list.getByRole('option')).toHaveCount(24);
    for (let index = 0; index < 8; index++) await message.press('ArrowDown', { delay: 60 });
    const activeOption = await message.getAttribute('aria-activedescendant');
    await list.hover();
    const beforeWheel = await list.evaluate(element => element.scrollTop);
    await page.mouse.wheel(0, 180);
    await expect.poll(() => list.evaluate(element => element.scrollTop)).toBeGreaterThan(beforeWheel);
    const scrollTop = await list.evaluate(element => element.scrollTop);
    const lookups = skillLookups, before = snapshots;
    // A real dock resize causes an unrelated parent render while the query stays unchanged.
    await resize.press('ArrowLeft', { delay: 60 });
    await expect.poll(() => snapshots).toBeGreaterThan(before + 2);
    expect(await list.evaluate(element => element.scrollTop)).toBe(scrollTop);
    expect(await message.getAttribute('aria-activedescendant')).toBe(activeOption);
    if (trigger === '/') expect(skillLookups).toBe(lookups);
    await message.focus(); await message.press('Escape');
    await expect(list).toBeHidden();
    await resize.press('ArrowRight', { delay: 60 });
    await message.fill('');
  };
  longSkills = true;
  await checkPickerScroll('/', skillOptions);
  longSkills = false;
  await referenceRow.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Add to chat', exact: true }).click();
  await message.click(); await page.keyboard.type('/lit');
  await expect(skillOptions.getByRole('option')).toBeVisible();
  await skillOptions.getByRole('option').click();
  await message.click(); await message.press('ControlOrMeta+A'); await message.press('Backspace');
  await expect(draftChips).toHaveCount(1);
  sendGate = new Promise(resolve => { releaseSend = resolve; });
  await panel.getByRole('button', { name: 'Steer conversation', exact: true }).click();
  await expect(draftChips).toHaveCount(0);
  await expect(panel.getByRole('group', { name: 'Your message', exact: true })).toHaveCount(2);
  await expect(panel.locator('.assistant-submission .assistant-reference')).toHaveCount(1);
  const transcriptGroups = panel.locator('.assistant-turn').first().getByRole('group', { name: /^(Your message|Assistant response)$/ });
  await expect(transcriptGroups).toHaveText([/What changed/, /Checking the document/, /document.md/]);
  await expect(transcriptGroups.last()).toBeInViewport();
  releaseSend(); sendGate = undefined;
  await expect(panel.locator('.assistant-steps').first()).not.toHaveAttribute('open');
  const openStep = async text => {
    const group = panel.locator('.assistant-step-group').filter({ hasText: text }).last();
    if (await group.getAttribute('open') === null) await group.locator(':scope > summary').click();
    await panel.locator('.assistant-steps').filter({ hasText: text }).last().locator('summary').click();
    await expect(panel.locator('.assistant-steps').getByText(text, { exact: true }).last()).toBeVisible();
  };
  await openStep('File reference received.');
  await expect(panel.getByRole('group', { name: 'Your message', exact: true })).toHaveCount(2);
  expect(sent.at(-1).message).toBe('');
  expect(sent.at(-1).skills).toEqual([]);
  expect(sent.at(-1).references).toEqual([assistantFixture.document]);
  await message.click(); await page.keyboard.type('/lit');
  await expect(skillOptions.getByRole('option')).toBeVisible();
  await skillOptions.getByRole('option').click();
  await expect(draftChips).toHaveCount(1);
  await message.press('End'); await page.keyboard.type('Focus on the unsaved paragraph.', { delay: 30 });
  await expect(panel.locator('.assistant-controls > button')).toHaveCount(1);
  await expect(panel.getByRole('button', { name: 'Stop response', exact: true })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Steer conversation' }).click();
  await expect(message).toHaveValue('');
  await openStep('Direction updated: focus on the unsaved paragraph.');
  expect(sent.at(-1).skills).toEqual([{ name: skill.name, path: skill.path }]);
  expect(sent.at(-1).message).toBe('$litzio-guide Focus on the unsaved paragraph.');
  // Check the accessible reading order both live and after reopening the same turn.
  const checkSteers = async () => {
    await expect(transcriptGroups).toHaveText([
      /What changed/, /Checking the document/, /document.md/, /File reference received/,
      /Focus on the unsaved paragraph/, /Direction updated/,
    ]);
    await expect(panel.getByRole('group', { name: 'Assistant response' }).getByRole('group', { name: 'Your message' })).toHaveCount(0);
  };
  await checkSteers();
  await expect(draftChips).toHaveCount(0);
  expect(sent[1].id).toBe('thread-1');
  await expect(panel.getByText('Context is nearly full. Start a new conversation soon.', { exact: true })).toBeVisible();
  // #3025: the line itself shows what the provider gives, without hovering.
  const usageLine = panel.getByRole('group', { name: 'Usage', exact: true });
  // A window that is shown again reads at once; otherwise a changed value arrives with the next 5s poll.
  const showWindowAgain = () => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await expect(usageLine).toHaveText('Usage5 hours 28%Weekly 12%Context 81%');
  await expect(usageLine.locator('[data-tone=warning]')).toHaveText('Context 81%');
  const usageHeight = (await usageLine.boundingBox()).height;
  await panel.getByRole('group', { name: 'Usage', exact: true }).hover();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('810 / 1,000 tokens · 81%');
  const contextTooltip = page.locator('[data-slot=tooltip-content][data-open]');
  await expect(contextTooltip).toContainText('ChatGPT login · example@example.invalid · plus');
  await expect(contextTooltip).toContainText('5 hours · 28% used');
  await expect(contextTooltip).toContainText('Weekly · 12% used');
  await expect(contextTooltip).toContainText('Resets ');
  // Quota windows remain single readable rows inside the tooltip, not clipped.
  for (const row of await contextTooltip.locator('p').all()) {
    if (!(await row.textContent()).includes('% used')) continue;
    expect(await row.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
  await page.mouse.move(0, 0);
  await expect(page.locator('[data-slot=tooltip-content]')).toHaveCount(0);
  summaryAccount = { ...summaryAccount, planType: 'business' };
  summaryLimits = [{ name: 'Codex', windows: [], planType: 'business',
    individualLimit: { limit: 500, used: 208.24, remainingPercent: 58, resetsAt: 1795478400 },
    credits: { hasCredits: true, unlimited: false, balance: null }, spendControlReached: true }];
  await showWindowAgain();
  await panel.getByRole('group', { name: 'Usage', exact: true }).hover();
  await expect(contextTooltip).toContainText('Individual limit · 208 / 500 · 42% used');
  await expect(contextTooltip).toContainText('58% remaining');
  await expect(contextTooltip).toContainText('Credits available');
  await expect(contextTooltip).toContainText('Spending limit reached.');
  for (const row of await contextTooltip.locator('p').all()) {
    expect(await row.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
  await page.mouse.move(0, 0); await expect(page.locator('[data-slot=tooltip-content]')).toHaveCount(0);
  summaryLimits = undefined; summaryAccount = { ...summaryAccount, planType: 'plus' };
  summaryFail = true;
  await showWindowAgain();
  await message.focus();
  const contextRing = panel.getByRole('group', { name: 'Usage', exact: true });
  for (let tab = 0; tab < 12 && !await contextRing.evaluate(element => element === document.activeElement); tab++) await page.keyboard.press('Tab');
  await expect(contextRing).toBeFocused();
  await expect(contextTooltip).toContainText('Unavailable');
  await expect(contextTooltip).not.toContainText('private provider failure');
  await expect(panel.getByRole('button', { name: 'Stop response', exact: true })).toBeEnabled();
  await panel.getByRole('group', { name: 'Usage', exact: true }).blur();
  await expect(page.locator('[data-slot=tooltip-content]')).toHaveCount(0);
  summaryFail = false; summaryAccount = { type: 'apiKey' };
  await showWindowAgain();
  await panel.getByRole('group', { name: 'Usage', exact: true }).hover();
  await expect(contextTooltip).toContainText('API key login');
  // Without limits their place stays empty and the line keeps its height.
  await expect(usageLine).toHaveText('Context 81%');
  expect((await usageLine.boundingBox()).height).toBe(usageHeight);
  await expect(contextTooltip).not.toContainText('Usage and limits');
  await page.mouse.move(0, 0); await expect(page.locator('[data-slot=tooltip-content]')).toHaveCount(0);
  summaryAccount = null;
  await showWindowAgain();
  await panel.getByRole('group', { name: 'Usage', exact: true }).hover();
  await expect(contextTooltip).toContainText('Codex login is required on the Host.');
  await expect(contextTooltip).not.toContainText('Usage and limits');
  await page.mouse.move(0, 0); await expect(page.locator('[data-slot=tooltip-content]')).toHaveCount(0);
  summaryAccount = { type: 'chatgpt', email: 'example@example.invalid', planType: 'plus' };
  if (screenshots) await page.screenshot({ path: 'tmp/931-evidence/running-1440-light-en.png' });
  if (screenshots) await page.screenshot({ path: 'tmp/983-before-1440.png' });
  // #1436/#1440: same observer and response, with a large single-poll growth.
  // Checking after layout used to lose bottom-follow and pull readers near the end.
  const progressTurn = selected.turns[0], progressItems = progressTurn.items;
  const steps = panel.locator('.assistant-steps[data-kind=reasoning]').first();
  const transcript = panel.locator('.assistant-transcript');
  const distanceFromEnd = () => transcript.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop);
  const progressReasoning = { id: 'progress-reasoning', kind: 'reasoning', text: 'Checking the document.' };
  // Preserve provider-observed user/submission identities while streaming work.
  progressTurn.items = [...progressItems.filter(item => item.kind === 'user'), progressReasoning];
  await expect(steps.locator('summary')).toContainText('Thinking… Checking the document.');
  await expect(steps).not.toHaveAttribute('open');
  // #3028: the current step replaces itself on one line; the status stays a single live region.
  const group = panel.locator('.assistant-step-group').first();
  const groupHeader = group.locator(':scope > summary');
  await expect(group).not.toHaveAttribute('open');
  await expect(panel.locator('.assistant-say')).toHaveText('Thinking…');
  await expect(groupHeader.locator('.assistant-work-label')).toHaveText('Checking the document.');
  await expect(panel.locator('.assistant-progress')).toHaveText('Thinking…');
  await expect(panel.locator('.assistant-progress')).toHaveClass(/sr-only/);
  await groupHeader.click();
  await steps.locator('summary').click();
  progressReasoning.text += ' More context arrived.';
  await expect(steps).toContainText('More context arrived.');
  await expect(steps).toHaveAttribute('open', '');
  const progressTool = { id: 'progress-tool', kind: 'tool', text: 'read_document · document.md', status: 'inProgress' };
  progressTurn.items.push(progressTool);
  await expect(groupHeader).toContainText('1 tool call');
  await expect(group).toHaveAttribute('open', '');
  const toolStep = panel.locator('.assistant-steps[data-kind=tool]').filter({ hasText: 'read_document · document.md' });
  await expect(toolStep.locator('summary')).toContainText('read_document · document.md');
  await expect(toolStep).not.toHaveAttribute('open');
  await expect(steps.locator('summary > span:first-of-type > span')).toHaveText('Thinking');
  await expect(steps).toHaveAttribute('open', '');
  await steps.locator('summary').click();
  const existingJump = panel.getByRole('button', { name: /Jump to bottom$/ });
  if (await existingJump.isVisible()) await existingJump.click();
  await expect.poll(distanceFromEnd).toBeLessThanOrEqual(2);
  progressTool.status = 'completed';
  const shellStep = { id: 'shell-step', kind: 'tool', text: "rg -n 'timeline' apps/editor", status: 'inProgress', work: { kind: 'execute', detail: 'apps/editor: timeline output' } };
  progressTurn.items.push(shellStep);
  await expect(groupHeader).toContainText('Ran 1 command · 1 tool call');
  await expect(groupHeader.locator('.assistant-work-label')).toHaveText("rg -n 'timeline' apps/editor");
  await expect(groupHeader.locator('.assistant-ticks > i')).toHaveCount(2);
  await expect(groupHeader.locator('.assistant-ticks > i').last()).toHaveAttribute('data-state', 'active');
  await expect(group).toHaveAttribute('open', '');
  const shellRow = panel.locator('.assistant-steps').last();
  await expect(shellRow.locator('summary')).toContainText("Command rg -n 'timeline'");
  await expect(shellRow).toHaveAttribute('data-status', 'inProgress');
  await expect(shellRow.locator('.screen-status')).toHaveText('In progress');
  await expect(shellRow.locator('.screen-status svg')).toBeVisible();
  await shellRow.locator('summary').click();
  await expect(shellRow.locator('pre')).toContainText("$ rg -n 'timeline' apps/editor\napps/editor: timeline output");
  await expect(steps).not.toHaveAttribute('open');
  shellStep.status = 'failed';
  await expect(shellRow).toHaveAttribute('data-status', 'failed');
  await expect(shellRow.locator('.screen-status')).toHaveText('Failed');
  await expect(shellRow.locator('.screen-status')).toHaveAttribute('data-tone', 'error');
  await expect(groupHeader).toContainText('Ran 1 command · 1 tool call · 1 failed');
  await expect(groupHeader.locator('.assistant-ticks > i').last()).toHaveAttribute('data-state', 'failed');
  await expect(toolStep, 'A completed step does not repeat its state').toHaveAttribute('data-status', 'completed');
  await expect(toolStep.locator('.screen-status')).toHaveCount(0);
  await shellRow.locator('summary').click();
  await expect(shellRow).not.toHaveAttribute('open');

  const progressAnswer = { id: 'progress-answer', kind: 'assistant', text: 'First answer.\n\n' + 'More explanation. 👨‍👩‍👧‍👦\n\n'.repeat(65) };
  // Progress observation remains independent of document and settings UI.
  await group.evaluate(el => { window.smoothSteps = el; window.smoothText = []; window.smoothObserver = new MutationObserver(() => {
    const text = el.closest('.assistant-response')?.querySelector('.assistant-markdown')?.textContent ?? '';
    if (text && window.smoothText.at(-1) !== text) window.smoothText.push(text);
  }); window.smoothObserver.observe(el.closest('.assistant-response'), { childList: true, characterData: true, subtree: true }); });
  progressTurn.items.push(progressAnswer);
  await expect(panel.locator('.assistant-markdown').first()).toContainText('More explanation.');
  expect(await group.evaluate(el => el === window.smoothSteps)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.smoothText.length)).toBeGreaterThan(1);
  expect(await page.evaluate(() => window.smoothText.every(text => !/[👨👩👧👦\u200d]/u.test(text.replaceAll('👨‍👩‍👧‍👦', ''))))).toBe(true);
  await page.evaluate(() => window.smoothObserver.disconnect());
  await expect(panel.locator('.assistant-progress')).toHaveText('Writing answer…');
  await expect.poll(() => group.evaluate(el => !!(el.compareDocumentPosition(el.closest('.assistant-response').querySelector('.assistant-answer')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await expect(steps).not.toHaveAttribute('open');
  await expect.poll(distanceFromEnd).toBeLessThanOrEqual(2);
  const transcriptBox = await transcript.boundingBox();
  // Target the transcript gutter; the center may hover a restored-message action
  // whose portalled tooltip becomes the native wheel target on Linux.
  await page.mouse.move(transcriptBox.x + 8, transcriptBox.y + transcriptBox.height / 2);
  // Streaming can increase the distance from the end before the wheel has moved
  // the viewport. Following can advance until the wheel event itself.
  const wheel = await transcript.evaluateHandle(el => {
    const position = { top: null };
    el.addEventListener('wheel', () => {
      const start = el.scrollTop;
      const settled = () => {
        if (el.scrollTop >= start) return;
        position.top = el.scrollTop;
        el.removeEventListener('scrollend', settled);
      };
      el.addEventListener('scrollend', settled);
    }, { once: true });
    return position;
  });
  await page.mouse.wheel(0, -100);
  await expect.poll(() => wheel.evaluate(position => position.top)).not.toBeNull();
  const readingTop = await wheel.evaluate(position => position.top);
  await wheel.dispose();
  await expect.poll(distanceFromEnd).toBeGreaterThan(30);
  progressAnswer.text += 'New material.\n\n'.repeat(35);
  const jump = panel.getByRole('button', { name: 'New content · Jump to bottom', exact: true });
  await expect(jump).toBeVisible();
  expect(await transcript.evaluate(el => el.scrollTop)).toBe(readingTop);
  await jump.click();
  await expect.poll(distanceFromEnd).toBeLessThanOrEqual(2);
  await expect(jump).toHaveCount(0);
  progressAnswer.text += 'Further material.\n\n'.repeat(35);
  await expect(panel.getByRole('group', { name: 'Assistant response' })).toContainText('Further material.');
  await expect.poll(distanceFromEnd).toBeLessThanOrEqual(2);
  // Streaming changes the content height without resizing the panel. The thumb must follow too.
  await expect.poll(() => transcript.evaluate(view => {
    const track = view.nextElementSibling;
    const thumb = track?.querySelector('.scrollbar-thumb');
    return !!thumb && Math.abs(view.getBoundingClientRect().bottom - parseFloat(getComputedStyle(track).paddingBottom)
      - thumb.getBoundingClientRect().bottom) < 2;
  })).toBe(true);
  // Reaching the bottom removes a focused jump; the keyboard position moves to the composer, not the page (#2674).
  await page.mouse.move(transcriptBox.x + 8, transcriptBox.y + transcriptBox.height / 2);
  await page.mouse.wheel(0, -100);
  const plainJump = panel.getByRole('button', { name: 'Jump to bottom', exact: true });
  await expect(plainJump).toBeVisible();
  await panel.getByRole('textbox').click();
  await page.keyboard.press('Shift+Tab');
  await expect(plainJump).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(plainJump).toHaveCount(0);
  await expect(panel.getByRole('textbox')).toBeFocused();
  progressTurn.items = progressItems;
  await expect(panel.getByText('The unsaved paragraph adds a clear qualification.', { exact: false })).toBeVisible();
  await panel.getByRole('button', { name: 'Close assistant', exact: true }).click();
  await expect(statusItem.locator('.assistant-status')).toHaveAttribute('data-status', 'working');
  selected.userInput = { requestId: 'question-983', turnId: selected.turns[0].id, questions: [
    { id: 'constructor', header: 'Scope', question: 'Which part should I explain?', isOther: true, isSecret: false, options: [{ label: 'Summary', description: 'Explain the main points.' }, { label: 'Details', description: 'Explain each step.' }] },
    { id: '__proto__', header: 'Private input', question: 'Enter a private example.', isOther: false, isSecret: true, options: null }
  ] };
  await expect(statusItem).toHaveAccessibleName('Expand Assistant roster — Needs your attention');
  await statusItem.focus();
  await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
  await expect(statusItem).toBeFocused();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('Needs your attention');
  const titleAssistant = page.locator('.title-actions .assistant-trigger');
  await expect(titleAssistant, 'Outside full screen, the title-strip button carries no status').toHaveAccessibleName('Assistant');
  await expect(titleAssistant).not.toHaveAttribute('data-status');
  await expect(titleAssistant.locator('.assistant-status')).toHaveCount(0);
  await statusTrigger.click();
  const questionCard = panel.getByTestId('assistant-question');
  await expect(questionCard).toBeVisible();
  expect(await questionCard.evaluate(el => !!el.closest('details'))).toBe(false);
  await questionCard.scrollIntoViewIfNeeded();
  expect(await questionCard.evaluate(el => !!el.closest('details'))).toBe(false);
  await expect(steps).not.toHaveAttribute('open');
  await expect(panel.locator('.assistant-progress')).toHaveText('Needs your attention');
  if (screenshots) await page.screenshot({ path: 'tmp/983-after-1440.png' });
  await questionCard.getByRole('radio', { name: /Summary/ }).check();
  await questionCard.getByLabel('Your answer').fill('private example');
  await expect(questionCard.getByLabel('Your answer')).toHaveAttribute('type', 'password');
  await panel.getByRole('button', { name: 'Close assistant' }).click();
  await page.getByRole('button', { name: /^Assistant(?: — |$)/ }).click();
  await expect(questionCard.getByRole('radio', { name: /Summary/ })).toBeChecked();
  await expect(questionCard.getByLabel('Your answer')).toHaveValue('private example');
  let releaseAnswer;
  answerGate = new Promise(resolve => { releaseAnswer = resolve; });
  await questionCard.getByRole('button', { name: 'Submit answers' }).click();
  await expect(questionCard.getByRole('button', { name: 'Submit answers' })).toBeDisabled();
  await expect.poll(() => submittedAnswers.length).toBe(1);
  releaseAnswer(); answerGate = undefined;
  await expect(questionCard).toHaveCount(0);
  expect(submittedAnswers).toEqual([{ action: 'answer', id: selected.id, turnId: selected.turns[0].id, requestId: 'question-983', answers: { constructor: { answers: ['Summary'] }, ['__proto__']: { answers: ['private example'] } } }]);
  selected.userInput = { requestId: 'other-983', turnId: selected.turns[0].id, questions: [{ id: 'constructor', header: 'Scope', question: 'Choose or describe.', isOther: true, isSecret: false, options: [{ label: 'Summary', description: 'Main points' }] }] };
  await expect(questionCard).toBeVisible();
  await questionCard.getByRole('radio', { name: 'Write another answer' }).check();
  await questionCard.getByLabel('Your answer').fill('Explain the assumptions');
  await questionCard.getByRole('button', { name: 'Submit answers' }).click();
  await expect(questionCard).toHaveCount(0);
  expect(submittedAnswers.at(-1).answers).toEqual({ constructor: { answers: ['Explain the assumptions'] } });
  selected.userInput = { requestId: 'expired-983', turnId: selected.turns[0].id, questions: [{ id: 'expired', header: 'Expiry', question: 'Pending question', isOther: false, isSecret: false, options: null }] };
  await expect(questionCard).toBeVisible();
  delete selected.userInput;
  await expect(questionCard).toHaveCount(0);
  expect(submittedAnswers.length).toBe(2);
  // Completion arrives while closed; opening acknowledges it and re-closing stays quiet.
  await panel.getByRole('button', { name: 'Close assistant', exact: true }).click();
  // A background settings refresh on reopen leaves input and admitted work available.
  settingsGate = new Promise(resolve => { releaseSettings = resolve; });
  await statusTrigger.click();
  await expect(message).toBeEnabled();
  await panel.getByRole('button', { name: 'Close assistant', exact: true }).click();
  releaseSettings(); settingsGate = undefined;
  // Disable the visibility-gated folder timer so only turn completion can request this revision.
  await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }));
  try {
    const revisionCheck = page.waitForRequest(request => {
      if (!request.url().startsWith(origin + '/api/folder-version?')) return false;
      const paths = request.url().match(/[?&]paths=([^&]+)/)?.[1];
      return paths && JSON.parse(decodeURIComponent(paths.replaceAll('+', ' '))).includes(assistantFixture.document);
    }, { timeout: 5000 });
    selected.turns[0].status = 'completed';
    await Promise.all([revisionCheck, expect(statusItem).toHaveAccessibleName('Expand Assistant roster — Completed (unread)')]);
  } finally {
    await page.evaluate(() => { delete document.visibilityState; });
  }
  await statusTrigger.click();
  await expect(message).toBeEnabled();
  await panel.getByRole('button', { name: 'Close assistant', exact: true }).click();
  await expect(statusItem).toHaveAccessibleName('Expand Assistant roster');
  await expect(statusItem.locator('.assistant-status')).toHaveCount(0);
  await statusTrigger.click();
  selected.turns[0].status = 'inProgress';
  await expect(panel.getByRole('button', { name: 'Stop response' })).toBeEnabled();
  // #2337: an answer that finishes below a reader scrolled up stays unread until the reader reaches the bottom.
  selected.turns[0].status = 'completed';
  const unseenTurn = { id: 'turn-unseen', status: 'inProgress', items: [{ id: 'unseen-answer', kind: 'assistant', text: 'An earlier paragraph.\n\n'.repeat(12) + 'An ending the reader has not reached.' }] };
  selected.turns.push(unseenTurn);
  await expect(panel.getByText('An ending the reader has not reached.', { exact: true })).toBeVisible();
  const readerBox = await transcript.boundingBox();
  await page.mouse.move(readerBox.x + 8, readerBox.y + readerBox.height / 2);
  await page.mouse.wheel(0, -400);
  await expect.poll(distanceFromEnd).toBeGreaterThan(30);
  unseenTurn.status = 'completed';
  const unseenEnd = panel.getByRole('button', { name: 'New content · Jump to bottom', exact: true });
  await expect(unseenEnd).toBeVisible();
  await panel.getByRole('button', { name: 'Close assistant', exact: true }).click();
  await expect(statusItem).toHaveAccessibleName('Expand Assistant roster — Completed (unread)');
  await statusTrigger.click();
  await unseenEnd.click();
  await expect.poll(distanceFromEnd).toBeLessThanOrEqual(2);
  await panel.getByRole('button', { name: 'Close assistant', exact: true }).click();
  await expect(statusItem.locator('.assistant-status')).toHaveCount(0);
  await statusTrigger.click();
  selected.turns.pop();
  selected.turns[0].status = 'inProgress';
  await expect(panel.getByRole('button', { name: 'Stop response' })).toBeEnabled();

  const actionButton = panel.locator('.assistant-controls > button');
  const buttonNode = await actionButton.elementHandle();
  await message.fill('Draft direction');
  await expect(actionButton).toHaveAccessibleName('Steer conversation');
  expect(await actionButton.evaluate((element, original) => element === original, buttonNode)).toBe(true);
  await actionButton.focus();
  selected.turns[0].status = 'completed';
  await expect(actionButton).toHaveAccessibleName('Send message');
  await expect(actionButton).toBeFocused();
  selected.turns[0].status = 'inProgress';
  await expect(actionButton).toHaveAccessibleName('Steer conversation');
  await expect(actionButton).toBeFocused();
  await message.fill('');
  await expect(actionButton).toHaveAccessibleName('Stop response');
  await expect(actionButton).toHaveCount(1);
  await actionButton.click();
  expect(selected.turns.at(-1).status).toBe('interrupted');
  await expect(panel.getByRole('button', { name: 'Model settings', exact: true })).toBeEnabled();
  // Assert direct completion state, without a reload or a polling assertion masking it.
  expect(await panel.locator('details').first().evaluate(element => element.open)).toBe(false);
  expect(await panel.getByText('The unsaved paragraph adds a clear qualification.', { exact: false }).isVisible()).toBe(true);
  const originalItems = selected.turns[0].items;
  const emptyItems = [{ id: 'empty-summary', kind: 'reasoning', text: ' \n ' },
    { id: 'empty-answer', kind: 'assistant', text: 'Completed without a reasoning summary.' }];
  selected.turns[0].items = emptyItems;
  await expect(panel.getByText('Completed without a reasoning summary.', { exact: true })).toBeVisible();
  if (screenshots) await page.screenshot({ path: 'tmp/976-evidence/empty-1440.png' });
  // #3026: the answer names the model the Host recorded, not the current choice; without one it stays empty.
  const answeredBy = panel.locator('.assistant-turn-model');
  await expect(answeredBy).toHaveCount(0);
  selected.turns[0].model = 'gpt-6-luna';
  await expect(answeredBy).toHaveText('Answered by: GPT Luna');
  await expect(composer.name).toHaveText('GPT Sol');
  selected.turns[0].model = 'unlisted-model';
  await expect(answeredBy).toHaveText('Answered by: unlisted-model');
  selected.turns[0].status = 'inProgress';
  await expect(answeredBy).toHaveCount(0);
  selected.turns[0].status = 'interrupted';
  await expect(answeredBy).toHaveCount(1);
  delete selected.turns[0].model;
  const emptyDisclosureCount = await panel.locator('details').count();
  selected.turns[0].items = originalItems;
  await expect(panel.getByText('The unsaved paragraph adds a clear qualification.', { exact: false })).toBeVisible();
  // Inject visibility explicitly: headless tab activation does not reliably hide a page.
  const visibility = async value => page.evaluate(value => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, value);
  await visibility('hidden');
  const hiddenSnapshots = snapshots;
  await expect.poll(() => snapshots, 'Open windows keep observing requests in background tabs').toBeGreaterThan(hiddenSnapshots);
  let releaseSnapshot;
  const blockedBefore = snapshotGateEntered;
  snapshotGate = new Promise(resolve => { releaseSnapshot = resolve; });
  await visibility('visible');
  await expect.poll(() => snapshotGateEntered).toBeGreaterThan(blockedBefore);
  const resumedSnapshots = snapshots;
  await visibility('hidden'); await visibility('visible'); await visibility('visible');
  await page.waitForTimeout(1300);
  expect(snapshots, 'Visibility changes do not overlap an in-flight snapshot').toBe(resumedSnapshots);
  releaseSnapshot(); snapshotGate = undefined;
  await expect.poll(() => snapshots).toBeGreaterThan(resumedSnapshots);
  await panel.getByRole('button', { name: 'Close assistant' }).click();
  await page.getByRole('button', { name: /^Assistant(?: — |$)/ }).click();
  setupMode = 'login';
  await panel.getByRole('button', { name: 'Close assistant' }).click();
  await page.getByRole('button', { name: /^Assistant(?: — |$)/ }).click();
  // #2713: the panel shows the provider's state and next step; the reason is the state's description.
  const setupLine = panel.getByTestId('assistant-provider-setup');
  await expect(setupLine).toContainText('Login required');
  await expect(setupLine.locator('[aria-description]')).toHaveAccessibleDescription('Sign in to Codex to start a conversation.');
  expect(loginChecks).toContain(true);
  expect(loginChecks, 'The panel shows sign-in without running full diagnostics').not.toContain(false);
  const setupSnapshots = snapshots;
  await expect.poll(() => snapshots, 'A historical provider warning does not stop observing a restored conversation').toBeGreaterThan(setupSnapshots);
  await panel.getByRole('button', { name: 'Close assistant' }).click();
  setupMode = 'ready';
  settingsGate = new Promise(resolve => { releaseSettings = resolve; });
  await page.getByRole('button', { name: /^Assistant(?: — |$)/ }).click();
  await expect(message).toBeEnabled();
  await resize.focus();
  diagnosticGate = new Promise(resolve => { releaseDiagnostics = resolve; });
  releaseSettings(); settingsGate = undefined;
  try { await expect(message).toBeEnabled(); }
  finally { releaseDiagnostics(); diagnosticGate = undefined; }
  expect(await resize.evaluate(element => document.activeElement === element), 'Setup completion preserves a later focus move').toBe(true);
  await panel.getByRole('button', { name: 'Close assistant' }).click();
  settingsGate = new Promise(resolve => { releaseSettings = resolve; });
  await editor.focus();
  await page.keyboard.press('Control+Shift+Y');
  await expect(message).toBeEnabled();
  await panel.getByRole('button', { name: 'Close assistant' }).click();
  await expect(editor).toBeFocused();
  releaseSettings(); settingsGate = undefined;
  // Reopening focuses the existing draft; the earlier response cannot focus a closed panel.
  await page.keyboard.press('Control+Shift+Y');
  await expect(message).toBeEnabled();
  expect(await message.evaluate(element => document.activeElement === element)).toBe(true);
  if (screenshots) await page.screenshot({ path: 'tmp/931-evidence/stopped-1440-light-en.png' });
  await panel.getByRole('button', { name: 'New conversation' }).click();
  await panel.getByRole('button', { name: 'Conversation history' }).click();
  if (screenshots) await page.screenshot({ path: 'tmp/931-evidence/history-1440-light-en.png' });
  await panel.getByRole('button', { name: /^What changed in the current document/ }).click();
  await expect(panel.getByRole('button', {name: 'Permission mode settings', exact: true})).toHaveText('Read-only');
  // #1811, #3025: only the provider is locked in an open conversation; the menu names the reason.
  await composer.open();
  for (const name of ['GitHub Copilot', 'Codex', 'Ollama']) await expect(composer.option('AI provider', name)).toBeDisabled();
  await expect(composer.group('AI provider')).toHaveAccessibleDescription('AI provider is fixed after a conversation starts. Start a new conversation to change it.');
  await expect(composer.group('AI provider').getByText('AI provider is fixed after a conversation starts.', { exact: false })).toBeVisible();
  await expect(composer.option('Model', 'GPT Luna')).toBeEnabled();
  await composer.close();
  await expect(panel.getByText('The unsaved paragraph adds a clear qualification.', { exact: false })).toBeVisible();
  await expect(panel.locator('.assistant-user .assistant-reference').filter({ hasText: '$litzio-guide' })).toHaveCount(1);
  await expect(panel.locator('.assistant-user').first().locator('.assistant-reference')).toHaveText(['document.md', 'Image 1', 'Image 2', 'Image 3']);
  // #1270: the history surface renders the API's original utterance and chips only.
  await expect(panel.locator('.assistant-user').first()).toContainText('What changed in the current document');
  // #1811: reusing a sent message fills an empty composer, appends on a new line otherwise, and never re-attaches files.
  const sentMessage = panel.locator('.assistant-user-message').first();
  const sentText = await sentMessage.locator('.assistant-user > span').first().textContent();
  const reuse = sentMessage.getByRole('button', { name: 'Reuse message', exact: true });
  await message.fill('');
  // The hidden actions stand beside the bubble: they add no height and never lie over the text.
  expect(await sentMessage.evaluate(el => {
    const bubble = el.querySelector('.assistant-user').getBoundingClientRect(), actions = el.querySelector('.assistant-user-actions').getBoundingClientRect();
    return [el.getBoundingClientRect().height === bubble.height, actions.right <= bubble.left, actions.left >= el.getBoundingClientRect().left];
  })).toEqual([true, true, true]);
  await sentMessage.hover(); await reuse.click();
  await expect(message).toHaveValue(sentText);
  await expect(message).toBeFocused();
  await message.fill('Draft');
  await sentMessage.hover(); await reuse.click();
  await expect(message).toHaveValue(`Draft\n${sentText}`);
  await expect(draftChips).toHaveCount(0);
  await message.fill('');
  await expect(panel).not.toContainText('# Litzio plugin authoring skill');
  await expect(panel).not.toContainText('Litzio read-only context (JSON):');
  const markdownSource = '# 답변 요약\n\n**중요한 조건**과 $x^2$, \\(x^2\\)를 확인합니다.[^n]\n\n- 첫 번째 항목\n- 두 번째 항목\n\n1. 조건 확인\n2. 결과 확인\n\n```js\nconst answer = "' + 'long-code-'.repeat(30) + '";\n```\n\n| 항목 | 설명 |\n| --- | --- |\n| 표 | ' + '긴내용'.repeat(70) + ' |\n\n\\[\na+b+c+d+e+f+g+h+i+j+k+l+m+n+o+p+q+r+s+t+u+v+w+x+y+z\n\\]\n\n[공식 안내](https://example.com/docs)\n\n[^n]: 답변 각주';
  selected.turns[0].status = 'inProgress';
  const streamingAnswer = selected.turns[0].items.find(item => item.kind === 'assistant');
  streamingAnswer.text = '```js\nconst partial = 1';
  await expect(panel.locator('.assistant-answer pre code')).toHaveText('const partial = 1');
  streamingAnswer.text += ';\n```\n\n$x';
  await expect(panel.locator('.assistant-answer')).toContainText('$x');
  streamingAnswer.text += '^2$';
  await expect(panel.locator('.assistant-answer .katex')).toBeVisible();
  selected.turns[0].status = 'completed';
  selected.turns[0].items.find(item => item.kind === 'assistant').text = markdownSource;
  const answer = panel.locator('.assistant-answer');
  const summary = answer.getByRole('heading', { name: '답변 요약' });
  await expect(summary).toBeVisible();
  await expect(answer.locator('.math.inline .katex')).toHaveCount(2);
  await expect(answer.locator('.math.block .katex-display')).toHaveCount(1);
  await expect(answer.locator('ul > li').first()).toHaveCSS('list-style-type', 'disc');
  await expect(answer.locator('ol > li').filter({ hasText: '조건 확인' })).toHaveCSS('list-style-type', 'decimal');
  expect(await summary.evaluate(node => Number(getComputedStyle(node).fontWeight))).toBeGreaterThan(
    await answer.locator('p').first().evaluate(node => Number(getComputedStyle(node).fontWeight)));
  expect(await summary.evaluate(node => parseFloat(getComputedStyle(node).marginBottom))).toBeGreaterThan(0);
  expect(await answer.locator('pre').evaluate(node => parseFloat(getComputedStyle(node).paddingLeft))).toBeGreaterThan(0);
  const header = answer.getByRole('columnheader').first();
  const cell = answer.getByRole('cell').first();
  expect(await header.evaluate(node => getComputedStyle(node).backgroundColor)).not.toBe(
    await cell.evaluate(node => getComputedStyle(node).backgroundColor));
  // Windows clipboard normalizes LF to CRLF; compare logical text after OS readback.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await sentMessage.hover(); await sentMessage.getByRole('button', { name: 'Copy message', exact: true }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(sentText);
  await panel.getByRole('button', { name: 'Copy answer', exact: true }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText().then(text => text.replace(/\r\n/g, '\n')))).toBe(markdownSource);
  await expect(panel.locator('.assistant-turn-actions [role=status]')).toHaveText('Copied');
  await answer.getByRole('button', { name: 'Copy code', exact: true }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText().then(text => text.replace(/\r\n/g, '\n')))).toBe('const answer = "' + 'long-code-'.repeat(30) + '";\n');
  await page.evaluate(() => {
    globalThis.__assistantOpened = [];
    globalThis.__assistantOpen = window.open;
    window.open = (...args) => { globalThis.__assistantOpened.push(args); return null; };
  });
  try {
    await answer.getByRole('link', { name: '공식 안내' }).click();
    expect(await page.evaluate(() => globalThis.__assistantOpened)).toEqual([['https://example.com/docs', '_blank', 'noopener']]);
  } finally { await page.evaluate(() => { window.open = globalThis.__assistantOpen; }); }
  const renderedText = await answer.locator('.assistant-markdown').innerText();
  await panel.getByRole('button', { name: 'New conversation' }).click();
  await panel.getByRole('button', { name: 'Conversation history' }).click();
  await panel.getByRole('button', { name: /^What changed in the current document/ }).click();
  await expect(summary).toBeVisible();
  expect(await answer.locator('.assistant-markdown').innerText()).toBe(renderedText.replace(/Copied/g, 'Copy code'));
  await panel.getByRole('button', { name: 'Copy answer', exact: true }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText().then(text => text.replace(/\r\n/g, '\n')))).toBe(markdownSource);

  await checkSteers();
  // One turn can contain commentary followed by a separate final answer.
  const finalSource = '**마지막 답변**\n\n조건을 확인하세요.';
  selected.turns[0].items.push({ id: 'final-1051', kind: 'assistant', text: finalSource });
  await expect(panel.getByText('마지막 답변', { exact: true })).toBeVisible();
  const turn = panel.locator('.assistant-turn').first();
  await expect(turn.getByRole('group', { name: 'Your message', exact: true }).first()).toContainText('What changed');
  await expect(turn.getByRole('group', { name: 'Assistant response', exact: true }).last()).toContainText('마지막 답변');
  const copyAnswer = turn.getByRole('button', { name: 'Copy answer', exact: true });
  expect(await copyAnswer.count(), 'One answer action per turn').toBe(1);
  expect(await turn.evaluate(element => element.lastElementChild.contains(element.querySelector('button[aria-label="Copy answer"]'))), 'Answer action follows all turn content').toBe(true);
  await copyAnswer.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(copyAnswer).toBeFocused();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toHaveText('Copy answer');
  expect(await copyAnswer.evaluate(element => element.matches(':focus-visible'))).toBe(true);
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => navigator.clipboard.readText().then(text => text.replace(/\r\n/g, '\n')))).toBe(markdownSource + '\n\n' + finalSource);
  const copyFailure = 'Clipboard access is unavailable. Select the plaintext and copy it manually.';
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: () => Promise.reject(new Error('Clipboard denied')) });
    Object.defineProperty(document, 'execCommand', { configurable: true, value: () => false });
  });
  try {
    await copyAnswer.click();
    await expect(copyAnswer).toHaveAccessibleDescription(copyFailure);
    await expect(panel.getByRole('alert').filter({hasText:copyFailure})).toBeVisible();
  } finally {
    await page.evaluate(() => {
      delete navigator.clipboard.writeText;
      delete document.execCommand;
    });
  }
  selected.turns[0].items.pop();
  await expect(panel.getByText('마지막 답변', { exact: true })).toHaveCount(0);

  if (screenshots) {
    for (const theme of ['light', 'dark']) {
      await panel.getByRole('button', { name: 'Close assistant' }).click();
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByTestId('theme').selectOption(theme);
      await page.getByTestId('ui-language').selectOption('ko');
      await closeSettingsDialog(page);
      await page.keyboard.press('Control+Shift+Y');
      for (const width of [1440, 640]) {
        await page.setViewportSize({ width, height: 1000 });
        await panel.locator('.assistant-transcript').evaluate(element => { element.scrollTop = 0; });
        expect(await panel.locator('.assistant-transcript').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
        await page.screenshot({ path: `tmp/982-evidence/${width}-${theme}.png` });
        selected.turns[0].status = 'inProgress';
        await expect(panel.getByRole('button', { name: '응답 중단', exact: true })).toBeEnabled();
        await page.screenshot({ path: `tmp/1485-running-${width}-${theme}-ko.png` });
        await panel.locator('textarea').fill('진행 중인 작업에 추가');
        await page.screenshot({ path: `tmp/1485-steer-${width}-${theme}-ko.png` });
        await panel.locator('textarea').fill('');
        selected.turns[0].status = 'completed';
        await expect(panel.getByRole('button', { name: '메시지 보내기', exact: true })).toBeDisabled();
        await panel.getByRole('button', { name: '답변 복사', exact: true }).scrollIntoViewIfNeeded();
        await page.screenshot({ path: `tmp/982-evidence/${width}-${theme}-bottom.png` });
      }
      await panel.getByRole('button', { name: '비서 닫기' }).click();
      await page.getByRole('button', { name: '설정', exact: true }).click();
      await page.getByTestId('ui-language').selectOption('en');
      await closeSettingsDialog(page);
      await page.keyboard.press('Control+Shift+Y');
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await panel.getByRole('button', { name: 'Close assistant' }).click();
    await editor.click();
    await page.keyboard.press('Control+Shift+Y');
  }
  await panel.getByRole('button', { name: 'Close assistant' }).click();
  await expect(editor).toBeFocused();
  await page.keyboard.type(' after assistant'); await expect(editor).toContainText('after assistant');
  await page.keyboard.press('Control+Shift+Y'); await expect(panel).toBeVisible();
  expect(await panel.evaluate(element => element.getBoundingClientRect().width)).toBe(wide);
  await panel.getByRole('button', { name: 'Close assistant' }).click();
  await page.getByRole('button', { name: 'Find documents and commands', exact: true }).click();
  await page.getByRole('combobox').fill('> Assistant');
  await page.getByRole('option', { name: 'Assistant', exact: true }).click(); await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'Close assistant' }).click();
  // A closed narrow-window assistant stays mounted to retain its conversation.
  // Reload must observe the real discard prompt, not that hidden dialog.
  await page.setViewportSize({ width: 640, height: 1000 });
  await waitForExplorerLayout(page);
  const expandExplorer = page.getByRole('button', { name: 'Expand Explorer', exact: true });
  if (await expandExplorer.isVisible()) await expandExplorer.click();
  await expect.poll(() => page.evaluate(() => {
    const search = document.querySelector('.command-center-trigger').getBoundingClientRect();
    const assistant = document.querySelector('.assistant-trigger').getBoundingClientRect();
    return document.documentElement.scrollWidth <= innerWidth && assistant.right <= innerWidth &&
      search.right <= assistant.left && Math.abs(search.left + search.width / 2 - innerWidth / 2) < 1;
  }), { message: 'Search stays centered and Assistant fits with Explorer expanded at 640px' }).toBe(true);
  await reloadDocument(page);
  await expect(page.getByRole('dialog', { name: 'Discard local changes?' })).toBeVisible();
  await page.getByRole('button', { name: 'Keep editing', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Discard local changes?' })).toHaveCount(0);
  await expect(editor).toContainText('after assistant');
  await page.getByTestId('save').click();
  await expect(page.getByTestId('status')).toHaveAttribute('data-operation', 'saved');
  await reloadDocument(page);
  await expect(page.getByRole('button', { name: 'File actions', exact: true })).toBeFocused();
  await expect(editor).toContainText('after assistant');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Appearance & language', exact: true }).click();
  await page.getByTestId('ui-language').selectOption('ko'); await page.getByTestId('theme').selectOption('dark');
  await closeSettingsDialog(page);
  await page.setViewportSize({ width: 640, height: 1000 });
  await editor.locator('p').first().click();
  await page.getByRole('button', { name: /^비서(?: — |$)/ }).click();
  await expect(page.getByRole('dialog', {name:'비서', exact:true})).toHaveAttribute('aria-modal', 'true');
  await expect(panel.getByRole('textbox')).toBeEnabled();
  expect(await panel.getByRole('textbox').evaluate(element => document.activeElement === element)).toBe(true);
  expect(await panel.evaluate(element => ({ width: element.getBoundingClientRect().width, overflow: element.scrollWidth > element.clientWidth }))).toEqual({ width: 640, overflow: false });
  const narrowMessage = panel.getByRole('textbox');
  const koreanDraft = '저장된 문서의 내용을 검토해 주세요.\n주요 결과를 세 문장으로 요약해 주세요.\n사용한 가정과 근거를 정리해 주세요.\n빠진 조건이나 예외가 있다면 알려 주세요.\n추가로 확인할 항목을 제안해 주세요.\n마지막에 다음 단계를 ';
  const koreanEnding = '알려 주세요.';
  await narrowMessage.fill(koreanDraft);
  await narrowMessage.press('ControlOrMeta+End');
  const ime = await page.context().newCDPSession(page);
  try {
    await ime.send('Input.imeSetComposition', { text: 'ㅇ', selectionStart: 1, selectionEnd: 1 });
    await ime.send('Input.imeSetComposition', { text: koreanEnding, selectionStart: koreanEnding.length, selectionEnd: koreanEnding.length });
    await ime.send('Input.insertText', { text: koreanEnding });
  } finally { await ime.detach(); }
  await expect(narrowMessage).toHaveValue(koreanDraft + koreanEnding);
  expect(await composerHeight(narrowMessage)).toBeGreaterThan(minimumComposerHeight);
  if (screenshots) await captureComposer('multiline-640-dark-ko');
  await narrowMessage.fill('');
  expect(await page.locator('.app-main').evaluate(element => element.inert)).toBe(true);
  await expect(composer.effort).toHaveText('높음');
  await panel.getByRole('button', {name: '모델 설정', exact: true}).click();
  await expect(page.getByRole('menu', {name: /^(Model settings|모델 설정)$/})).toBeVisible();
  await assertChoiceContrast();
  await page.keyboard.press('Escape');
  // Without Desktop the log items are disabled in the actions menu; their reason shows on the item, from the keyboard too.
  await panel.getByRole('button', { name: '대화 기록', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('button', { name: '더 많은 작업', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  const logItem = page.getByRole('menuitem', { name: '공급자 로그를 메모장에서 열기', exact: true });
  await expect(logItem).toHaveAttribute('aria-disabled', 'true');
  const logReason = page.locator('[data-slot="tooltip-content"][data-open]').filter({ hasText: '공급자 로그 열기는 Windows Desktop에서 지원합니다.' });
  await expect(page.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('End'); await page.keyboard.press('ArrowUp');
  await expect(logItem).toBeFocused();
  await expect(logReason).toBeVisible();
  // Escape closes the reason first, then the menu.
  await page.keyboard.press('Escape');
  await expect(logReason).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(logItem).toBeHidden();
  await expect(panel.getByRole('button', { name: '더 많은 작업', exact: true })).toBeFocused();
  // The modal overlay keeps a visible, named keyboard position in the panel or title actions until it wraps.
  for (const key of ['Tab', 'Shift+Tab']) {
    await panel.getByRole('textbox').focus();
    const stops = [];
    for (let step = 0; step < 40; step++) {
      await page.keyboard.press(key);
      // Tabbing through the transcript scrolls it. At the bottom the focused jump
      // can disappear and hand focus to the composer before the next key.
      const stop = await transcript.evaluate(async el => {
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        await frame();
        let element, top;
        do {
          element = document.activeElement;
          top = el.scrollTop;
          await frame();
        } while (element !== document.activeElement || top !== el.scrollTop);
        return { inside: !!element?.closest('[data-testid="assistant-panel"], .title-actions'), visible: !!element?.matches(':focus-visible'),
          name: (element?.getAttribute('aria-label') || element?.textContent?.trim() || '').slice(0, 40), tag: element?.tagName, composer: element?.tagName === 'TEXTAREA' };
      });
      stops.push(stop);
      if (stop.composer) break;
    }
    expect(stops.at(-1)?.composer, `${key} wraps back to the composer inside the overlay`).toBe(true);
    expect(stops.filter(stop => !stop.inside || !stop.visible || !stop.name), `${key} stops stay inside the overlay with a visible focus and a name`).toEqual([]);
  }

  if (screenshots) {
  await panel.getByRole('textbox').click(); await page.keyboard.type('/lit');
  await expect(panel.getByRole('listbox', { name: '명령과 스킬' }).getByRole('option')).toBeVisible();
  if (screenshots) await page.screenshot({ path: 'docs/design/assets/assistant-skills-1047/list-640-dark-ko.png' });
  await panel.getByRole('listbox', { name: '명령과 스킬' }).getByRole('option').click();
  if (screenshots) await page.screenshot({ path: 'docs/design/assets/assistant-skills-1047/chip-640-dark-ko.png' });
  await panel.locator('.assistant-composer .assistant-reference').getByRole('button').click(); await panel.getByRole('textbox').fill('');
  }
  if (screenshots) await page.screenshot({ path: 'tmp/931-evidence/assistant-640-dark-ko.png' });
  if (screenshots) await page.screenshot({ path: 'tmp/983-before-640.png' });

  selected.userInput = { requestId: 'ko-983', turnId: selected.turns.at(-1).id, questions: [{ id: 'ko', header: '설명 범위', question: '문서에서 어떤 내용을 자세히 설명할까요?', isOther: true, isSecret: false, options: [{ label: '핵심 내용', description: '문서의 핵심 내용과 주요 조건을 함께 설명합니다.' }, { label: '단계별 설명', description: '각 단계의 근거와 가정을 자세히 설명합니다.' }] }] };
  await expect(questionCard).toBeVisible();
  await questionCard.scrollIntoViewIfNeeded();
  await questionCard.getByRole('radio', { name: '직접 입력' }).check();
  await questionCard.getByLabel('답변', { exact: true }).fill('주요 가정과 예외 조건을 설명해 주세요.');
  await questionCard.getByRole('button', { name: '답변 제출' }).scrollIntoViewIfNeeded();
  await expect(questionCard.getByRole('button', { name: '답변 제출' })).toBeInViewport();
  if (screenshots) await page.screenshot({ path: 'tmp/983-after-640.png' });
  expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  delete selected.userInput;
  await expect(questionCard).toHaveCount(0);
  selected.turns[0].items = emptyItems;
  await expect(panel.getByText('Completed without a reasoning summary.', { exact: true })).toBeVisible();
  if (screenshots) await page.screenshot({ path: 'tmp/976-evidence/empty-640.png' });
  expect(emptyDisclosureCount, 'Empty reasoning must not offer a disclosure at 1440px').toBe(0);
  expect(await panel.locator('details').count(), 'Empty reasoning must not offer a disclosure in restored history at 640px').toBe(0);
  selected.turns[0].items = originalItems;

  await panel.getByRole('button', { name: '비서 닫기' }).click(); await expect(editor).toBeFocused();
  expect(await page.locator('.app-main').evaluate(element => element.inert)).toBe(false);
  if (screenshots) await page.screenshot({ path: 'tmp/931-evidence/closed-640-dark-ko.png' });
  await page.getByRole('button', { name: /^비서(?: — |$)/ }).click();
  await panel.getByRole('button', { name: '새 대화' }).click();
  await panel.getByRole('button', { name: '비서 닫기' }).click();
  setupMode = 'login'; await page.getByRole('button', { name: /^비서(?: — |$)/ }).click();
  await expect(setupLine).toContainText('로그인 필요');
  await expect(setupLine.locator('[aria-description]')).toHaveAccessibleDescription('대화를 시작하려면 Codex에 로그인하세요.');
  await expect(panel.getByRole('textbox')).toBeEnabled();
  // The settings parts bring their Codex sign-in steps into the line.
  await expect(setupLine.getByTestId('assistant-cli-login')).toHaveText('로그인');
  await expect(setupLine.getByTestId('assistant-cli-login-device')).toHaveText('장치 코드로 로그인');
  if (screenshots) await page.screenshot({ path: 'tmp/931-evidence/setup-640-dark-ko.png' });
  // The setup line opens settings on that provider's diagnostics.
  const assistantSettings = setupLine.getByRole('button', { name: '진단', exact: true });
  await assistantSettings.click();
  // One step in, the screen has its own title and the way back instead of its category's title (#3016).
  await expect(settingsModal.getByRole('button', { name: '돌아가기: 비서', exact: true })).toBeVisible();
  await expect(settingsModal.getByRole('heading', { name: '비서', exact: true })).toHaveCount(0);
  await expect(settingsModal.getByRole('heading', { name: 'Codex 진단', exact: true })).toBeVisible();
  await closeSettingsDialog(page);
  await expect(panel).toBeVisible();
  await expect(assistantSettings).toBeFocused();
  await panel.getByRole('button', { name: '비서 닫기' }).click();
  await expect(panel).toBeHidden();
  expect(await page.locator('.app-main').evaluate(element => element.inert)).toBe(false);
  const unavailableModels = route => route.fulfill({ status: 503, json: { error: 'Codex CLI is unavailable on the Host.' } });
  await page.route('**/api/assistant/models*', unavailableModels);
  setupMode = 'missing'; await page.getByRole('button', { name: /^비서(?: — |$)/ }).click();
  // The Host also rejects the model list with the same reason; the panel reports it once, as the state's description.
  const unavailableText = '이 컴퓨터에서 Codex CLI를 찾을 수 없습니다. 설치 후 설정에서 진단을 실행하세요.';
  await expect(setupLine).toContainText('설치 필요');
  await expect(setupLine.locator('[aria-description]')).toHaveAccessibleDescription(unavailableText);
  await expect(panel.locator(`[aria-description="${unavailableText}"]`)).toHaveCount(1);
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await expect(setupLine.getByRole('button', { name: '진단', exact: true })).toBeVisible();
  await expect(setupLine.getByTestId('assistant-cli-install')).toHaveText('설치', { useInnerText: true });
  await expect(setupLine.getByTestId('assistant-cli-install')).toHaveAccessibleName('설치');
  await panel.getByRole('button', { name: '비서 닫기' }).click();
  await page.unroute('**/api/assistant/models*', unavailableModels);
  setupMode = 'ready';
  await page.getByRole('button', { name: /^비서(?: — |$)/ }).click();
  await panel.getByRole('button', { name: '새 대화' }).click();
  await panel.getByRole('button', { name: '비서 닫기' }).click();
  // #1360: send the saved path directly; keep manual settings and unsaved document content.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: '설정', exact: true }).click();
  await page.getByTestId('ui-language').selectOption('en'); await page.getByTestId('theme').selectOption('light');
  await page.getByTestId('page-background').selectOption('paper');
  await closeSettingsDialog(page);
  await editor.locator('p').first().click(); await page.keyboard.press('End'); await page.keyboard.type(' display settings draft');
  const documentBeforeDisplay = await editor.textContent();
  await page.getByRole('button', { name: /^Assistant(?: — |$)/ }).click();
  await expect(panel.getByRole('textbox')).toBeEnabled();
  await panel.getByRole('textbox').fill('이 문서의 저장본을 읽어 주세요.');
  await panel.getByRole('textbox').press('Enter');
  await expect(panel.locator('.assistant-turn')).toHaveCount(1);
  selected.turns[0].status = 'completed';
  expect(sent.at(-1).document.path).toBe(assistantFixture.document);
  expect(sent.at(-1).displayClient).toBeUndefined();
  await page.getByRole('button', {name:'Settings',exact:true}).click();
  await page.getByTestId('page-background').selectOption('flat');
  await expect(page.locator('html')).toHaveAttribute('data-page','flat');
  await page.getByTestId('page-background').selectOption('paper');
  await expect(page.getByTestId('page-background')).toHaveValue('paper');
  if(screenshots){await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:'docs/design/assets/single-host-connection/after-1440-light.png',mask:[page.locator('.activity-bar-status'),page.locator('.document-location'),page.locator('.sidebar-folder-header')]});}
  await page.getByTestId('ui-language').selectOption('ko');await page.getByTestId('theme').selectOption('dark');
  await closeSettingsDialog(page);
  await expect(editor).toHaveText(documentBeforeDisplay);
  await panel.getByRole('button', {name:'새 대화'}).click();
  await panel.getByRole('button', {name:'비서 닫기'}).click();
  // Global provider autosave retires the prior conversation; composer overrides above do not save settings.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: /^비서(?: — |$)/ }).click();
  await expect(panel.getByRole('textbox')).toBeEnabled();
  await panel.getByRole('textbox').fill('Before provider switch');
  await panel.getByRole('textbox').press('Enter');
  await expect(panel.locator('.assistant-turn[data-status="inProgress"]')).toBeVisible();
  await page.getByRole('button', { name: '설정', exact: true }).click();
  await page.getByTestId('ui-language').selectOption('en'); await page.getByTestId('theme').selectOption('light');
  await page.getByRole('navigation', { name: 'Settings categories' }).getByRole('button', { name: 'Assistant', exact: true }).click();
  const writesBeforeProvider = settingsWrites.length;
  await page.getByLabel('Default AI provider', { exact: true }).selectOption('copilot');
  await expect(page.getByLabel('Model', { exact: true })).toHaveValue('auto');
  await expect(page.getByLabel('Reasoning effort', { exact: true })).toHaveValue('medium');
  await expect(page.getByText('Litzio skills', { exact: true })).toHaveCount(0);
  await expect.poll(() => settingsWrites.length).toBe(writesBeforeProvider + 1);
  // Official default changes preserve the current conversation and turn behind Settings.
  await expect(panel.locator('.assistant-turn[data-status="inProgress"]')).toBeVisible();
  await closeSettingsDialog(page);
  await expect(panel.getByRole('button', { name: 'Stop response' })).toBeVisible();
  await panel.getByRole('button', { name: 'Stop response' }).click();
  await panel.getByRole('button', { name: 'New conversation' }).click();
  await composer.open();
  await composer.option('Session mode', 'Plan').click();
  await composer.option('Reasoning effort', 'high').click();
  await composer.close();
  await message.fill('/lit');
  await skillOptions.getByRole('option').click();
  await expect(message).toHaveValue('$litzio-guide ');
  await panel.getByRole('textbox').fill('After provider switch');
  await panel.getByRole('textbox').press('Enter');
  await expect(panel.getByText('After provider switch', { exact: true })).toBeVisible();
  expect(sent.at(-1).model).toBe('auto');
  expect(sent.at(-1).mode).toBe('plan');
  expect(sent.at(-1).reasoningEffort).toBe('high');
  expect(sent.at(-1).id).toBeUndefined();
  expect(sent.at(-1).skills).toEqual([]);
  await message.fill('Wait until completion');
  await expect(panel.locator('.assistant-controls > button')).toHaveAccessibleName('Stop response');
  const copilotSendCount = sent.length;
  await message.press('Enter');
  expect(sent.length).toBe(copilotSendCount);
  await message.fill('');
  // Rollback to ACP: no account read.
  const readsBeforeCopilot = summaryReads;
  await panel.getByRole('group', { name: 'Usage', exact: true }).hover();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toBeVisible();
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).not.toContainText('Account');
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('15,000 / 200,000');
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('Session cost: 0.25 USD');
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('Latest reported usage: 14,000');
  await expect(page.locator('[data-slot=tooltip-content][data-open]')).toContainText('Copilot does not provide account limit information.');
  expect(summaryReads).toBe(readsBeforeCopilot);
  await page.mouse.move(0, 0);
  await expect(panel.getByRole('alert')).toHaveCount(0);
  if (screenshots) {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByTestId('ui-language').selectOption('ko'); await page.getByTestId('theme').selectOption('dark');
    await closeSettingsDialog(page);
    for (const width of [1440, 640]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.screenshot({ path: `tmp/1181/evidence/copilot-${width}-dark-ko.png` });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole('button', { name: '설정', exact: true }).click();
    await page.getByTestId('ui-language').selectOption('en'); await page.getByTestId('theme').selectOption('light');
    await closeSettingsDialog(page);
  }
  await expect(composer.effort).toHaveCount(0);
  await panel.getByRole('button', { name: 'Stop response', exact: true }).click();
  const expandExplorerForReference = page.getByTestId('activity-bar').getByRole('button', { name: 'Expand Explorer', exact: true });
  if (await expandExplorerForReference.isVisible()) await expandExplorerForReference.click();
  await referenceRow.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Add to chat', exact: true }).click();
  selected.supportsSteering = true; selected.copilot.accountUsage = true;
  await message.fill('Prompt lost before provider record');
  await message.press('Enter');
  await expect(panel.getByRole('group', { name: 'Your message', exact: true }).filter({ hasText: 'Prompt lost before provider record' })).toHaveCount(1);
  await expect(panel.locator('.assistant-turn .assistant-user').filter({ hasText: 'Prompt lost before provider record' })).toHaveCount(1);
  await panel.getByRole('group', { name: 'Usage', exact: true }).hover();
  await expect(contextTooltip).toContainText('2.3% used');
  await expect(contextTooltip).not.toContainText('Copilot does not provide account limit information.');
  await page.mouse.move(0, 0);
  const failedPrompt = selected.turns.at(-1);
  failedPrompt.status = 'failed'; failedPrompt.error = 'Prompt transport failed before recording';
  const failedPromptId = sent.at(-1).submissionId;
  receipts.set(failedPromptId, { submission: { id: failedPromptId, status: 'unknown', conversationId: selected.id, error: failedPrompt.error }, conversation: selected });
  await expect(panel).toContainText('Prompt transport failed before recording');
  const sendsBeforeResume = sent.length;
  await panel.getByRole('button', { name: 'Close assistant', exact: true }).click();
  await page.getByRole('button', { name: /^Assistant(?: — |$)/ }).first().click();
  await expect(panel.getByRole('group', { name: 'Your message', exact: true }).filter({ hasText: 'Prompt lost before provider record' })).toHaveCount(1);
  await expect(message).toBeEnabled();
  await expect(panel.locator('.assistant-submission')).toHaveCount(0);
  expect(sent.length).toBe(sendsBeforeResume);
  await composer.choose('Model', 'Copilot fixture model');
  // A background lookup can deliver the rejection before the lost POST is visible.
  // Exercise the lost-response state first, then allow receipt reconciliation.
  receiptGate = new Promise(resolve => { releaseReceipt = resolve; });
  try {
    await message.fill('Recover supported model'); await message.press('Enter');
    await expect(panel.getByText('Fixture rejection response lost', { exact: true })).toBeVisible();
  } finally { releaseReceipt(); receiptGate = undefined; }
  const retryId = sent.at(-1).submissionId;
  await message.fill('New draft survives retry');
  await composer.choose('Reasoning effort', 'max');
  await panel.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(panel.locator('.assistant-submission')).toHaveCount(0);
  expect(sent.at(-1).submissionId).toBe(retryId);
  await expect(message).toHaveValue('New draft survives retry');
  // Navigation during a response does not stop that response.
  const runningConversation = selected;
  await panel.getByRole('button', { name: 'Conversation history', exact: true }).click();
  await expect(panel.locator('.assistant-history')).toBeVisible();
  await panel.getByRole('button', { name: 'New conversation', exact: true }).click();
  expect(runningConversation.turns.at(-1).status).toBe('inProgress');
  await message.fill('Uncertain first');
  const beforeLost = sent.length;
  await message.press('Enter');
  await expect(panel.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
  await message.fill('Preserved after lost response');
  if (screenshots) await panel.screenshot({ path: 'tmp/1542-retry-1440.png' });
  revealLost = true; // Same live Host still has the accepted submission.
  await panel.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(panel.locator('.assistant-submission')).toHaveCount(0);
  expect(sent.length).toBe(beforeLost + 1);
  await expect(message).toHaveValue('Preserved after lost response');
  await expect(panel.getByRole('group', { name: 'Your message', exact: true }).filter({ hasText: 'Uncertain first' })).toHaveCount(1);
  await panel.getByRole('button', { name: 'Stop response', exact: true }).click();
  await panel.getByRole('button', { name: 'New conversation', exact: true }).click();
  revealLost = false;
  await message.fill('Uncertain first'); await message.press('Enter');
  await expect(panel.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
  const lostId = sent.at(-1).submissionId, beforeRestartRetry = sent.length;
  // Response loss -> Host restart: the provider ran, but the replacement Host has no receipt.
  receipts.clear(); lostResult = undefined; forgottenSubmissions = true;
  await message.fill('Separate draft after restart');
  await panel.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(panel.getByText('Unable to confirm acceptance', { exact: true })).toBeVisible();
  expect(sent.length, 'Retry after Host restart must never dispatch the forgotten submission').toBe(beforeRestartRetry);
  await expect(message).toHaveValue('Separate draft after restart');
  const newSend = panel.getByRole('button', { name: 'Send as new', exact: true });
  await newSend.hover();
  await expect(page.getByText('Send the original message as a new request. The previous request may already have run.', { exact: true })).toBeVisible();
  if (screenshots) await panel.screenshot({ path: 'tmp/1542-restart-retry-1440.png' });
  allowNewSend = true;
  await newSend.click();
  await expect.poll(() => sent.length).toBe(beforeRestartRetry + 1);
  expect(sent.at(-1).submissionId).not.toBe(lostId);
  expect(sent.at(-1).message).toBe('Uncertain first');
  await expect(panel.locator('.assistant-submission')).toHaveCount(0);
  forgottenSubmissions = false;
  await expect(message).toHaveValue('Separate draft after restart');
  await panel.getByRole('button', { name: 'Close assistant', exact: true }).click();

  if (screenshots) {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await settingsModal.getByRole('button', { name: 'Assistant', exact: true }).click();
    await page.screenshot({ path: 'tmp/880-evidence/copilot-1440-light-en.png' });
    await settingsModal.getByRole('button', { name: 'Appearance & language', exact: true }).click();
    await page.getByTestId('ui-language').selectOption('ko'); await page.getByTestId('theme').selectOption('dark');
    await page.getByRole('navigation', { name: '설정 분류' }).getByRole('button', { name: '비서', exact: true }).click();
    await expect(page.getByLabel('기본 AI 공급자', { exact: true })).toHaveValue('copilot');
    await page.screenshot({ path: 'tmp/880-evidence/copilot-1440-dark-ko.png' });
    await page.setViewportSize({ width: 640, height: 1000 });
    await expect(page.getByLabel('모델', { exact: true })).toHaveValue('auto');
    expect(await page.locator('.settings-content').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    if (screenshots) await page.screenshot({ path: 'tmp/880-evidence/copilot-640-dark-ko.png' });
    await page.getByLabel('AI 기본 언어', { exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: 'tmp/880-evidence/copilot-640-dark-ko-scrolled.png' });
    await closeSettingsDialog(page);
    await page.getByRole('button', { name: /^비서(?: — |$)/ }).click();
    await panel.getByRole('button', { name: '새 대화', exact: true }).click();
    for (const width of [1440, 640]) {
      await page.setViewportSize({ width, height: 1000 });
      await panel.getByRole('button', { name: '모델 설정', exact: true }).click();
      await page.screenshot({ path: `tmp/880-evidence/copilot-options-${width}-dark-ko.png` });
      await page.keyboard.press('Escape');
    }
    await panel.getByRole('button', { name: '비서 닫기' }).click();
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  // Admission is already known even when the provider's user row is late (#1522).
  await page.getByRole('button', { name: /^(Settings|설정)$/ }).click();
  await page.getByTestId('ui-language').selectOption('en'); await page.getByTestId('theme').selectOption('light');
  await closeSettingsDialog(page);
  await page.getByRole('button', { name: /^Assistant(?: — |$)/ }).click();
  if (await panel.getByRole('button', { name: 'Stop response', exact: true }).isVisible()) await panel.getByRole('button', { name: 'Stop response', exact: true }).click();
  await panel.getByRole('button', { name: 'New conversation', exact: true }).click();
  let releaseLateSnapshot, releaseLateReceipt;
  snapshotGate = new Promise(resolve => { releaseLateSnapshot = resolve; });
  receiptGate = new Promise(resolve => { releaseLateReceipt = resolve; });
  await message.fill(longDraft);
  expect(await composerHeight()).toBeGreaterThan(minimumComposerHeight);
  await message.press('Enter');
  await expect(message).toHaveValue('');
  expect(await composerHeight()).toBe(minimumComposerHeight);
  await expect(panel.locator('.assistant-submission')).toContainText(acceptedBeforeObservation);
  await expect(panel.locator('.assistant-submission-status')).toHaveCount(0);
  await expect(panel.getByRole('group', { name: 'Your message', exact: true })).toHaveCount(1);
  expect(sent.filter(value => value.message === longDraft).length).toBe(1);
  releaseLateSnapshot(); snapshotGate = undefined; releaseLateReceipt(); receiptGate = undefined;
  await expect(panel.locator('.assistant-submission')).toHaveCount(0);
  await expect(panel.getByRole('group', { name: 'Your message', exact: true })).toHaveCount(1);
  await panel.getByRole('button', { name: 'Stop response', exact: true }).click();
  // #1548: provider history may still lack its correlated row after Stop.
  await panel.getByRole('button', { name: 'New conversation', exact: true }).click();
  await message.fill(acceptedBeforeObservation); await message.press('Enter');
  await expect(panel.locator('.assistant-submission-status')).toHaveCount(0);
  for (const turn of selected.turns) for (const item of turn.items) if (item.kind === 'user') item.userMessageSource = 'host';
  const previousConversation = selected.id;
  await panel.getByRole('button', { name: 'Stop response', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'New conversation', exact: true })).toBeEnabled();
  // Paced input leaves time for the idle observer, as ordinary user typing would.
  await panel.getByRole('button', { name: 'New conversation', exact: true }).click();
  await composer.choose('Model', 'Copilot fixture model');
  await message.pressSequentially('A separate conversation', { delay: 100 });
  await message.press('Enter');
  await expect.poll(() => sent.at(-1).message).toBe('A separate conversation');
  expect(sent.at(-1).id, 'New conversation must not send the previous provider ID').toBeUndefined();
  expect(selected.id).not.toBe(previousConversation);
  await expect(panel.getByText('Accepted before observation', { exact: true })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Stop response', exact: true }).click();
  await panel.getByRole('button', { name: 'Close assistant', exact: true }).click();
  const replacement = { ...copilotModels[0], id: 'replacement', model: 'replacement', displayName: 'Replacement model' };
  let releaseProviderRecheck;
  const providerRecheckGate = new Promise(resolve => { releaseProviderRecheck = resolve; });
  await page.route('**/api/assistant/models?provider=copilot&cache=revalidate', async route => {
    await providerRecheckGate;
    await route.fulfill({ json: { provider: 'copilot', copilot: copilotOptions, models: [replacement], updatedAt: 1793590000001 } });
  });
  // #2724: Settings keeps the default provider's last healthy check; only the panel checks again here.
  const copilotRow = settingsModal.getByRole('button', { name: 'Copilot models', exact: true }).locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " shared-row ")]');
  const defaultModel = settingsModal.getByLabel('Model', { exact: true });
  try {
    await page.getByRole('button', { name: /^Assistant(?: — |$)/ }).first().click();
    await expect(message).toBeEnabled();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await settingsModal.getByRole('button', { name: 'Assistant', exact: true }).click();
    await expect(copilotRow).toContainText('Available');
    await expect(defaultModel).toHaveValue(settings.model);
    await settingsModal.getByLabel('AI default language', { exact: true }).selectOption('ko');
  } finally { releaseProviderRecheck(); }
  await expect(settingsModal.getByLabel('AI default language', { exact: true })).toHaveValue('ko');
  await expect(defaultModel).toHaveValue(settings.model);
  await closeSettingsDialog(page);
  await expect(panel.getByText('Choose a model and reasoning effort from the available list.', { exact: true })).toBeVisible();
  await composer.choose('Model', 'Replacement model');
  await expect(composer.name).toHaveText('Replacement model');
  // Restore preferences for the other stable scenarios.
  await page.evaluate(prefix => { localStorage.setItem(prefix + '.uiLanguage', 'en'); localStorage.setItem(prefix + '.theme', 'light'); localStorage.removeItem(prefix + '.assistantWidth'); localStorage.removeItem(prefix + '.assistantConversation.v2'); }, brand.storagePrefix);
  return { settings: true, minimumViewport: true, nativeDocumentPreserved: true, conversations: true };
}
