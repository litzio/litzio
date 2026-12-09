// Spike #2339 only: capture the two conversation switcher drafts with synthetic conversations and measure them.
// pnpm browser:test spike-assistant-switcher
async (page, { expect, openPath, assistantFixture, brand }) => {
  const OUT = 'docs/spikes/assets/2339-assistant-switcher';
  const settings = { provider: 'codex', permissionMode: 'opened-folders', model: 'gpt-6-luna', reasoningEffort: 'low' };
  await page.route('**/api/assistant/settings*', r => r.fulfill({ json: settings }));
  await page.route('**/api/assistant/models*', r => r.fulfill({ json: { provider: 'codex', models: [{ id: 'luna', model: settings.model, displayName: 'GPT Luna', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] }] } }));
  await page.route('**/api/assistant/diagnostics*', r => r.fulfill({ json: { connected: true, account: { type: 'chatgpt' } } }));
  await page.route('**/api/assistant/conversations*', r => r.fulfill({ json: [] }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPath(page, assistantFixture.document);
  const panel = page.getByTestId('assistant-panel');
  const trigger = page.locator('.assistant-trigger');
  // Folder and path details are masked; in the 640 overlay the panel covers everything but the title strip.
  const mask = async () => await panel.evaluate(node => node.classList.contains('assistant-panel--overlay'))
    ? [page.locator('.command-center-trigger .document-path')]
    : [page.locator('.activity-bar-status'), page.locator('.document-location'), page.locator('.sidebar-folder-header'), page.locator('.command-center-trigger .document-path')];
  const setup = async ({ draft, count, width, theme, viewport, collapsed = false }) => {
    await page.evaluate(({ prefix, draft, count, width, theme, collapsed }) => {
      localStorage.setItem(prefix + '.uiLanguage', 'ko'); localStorage.setItem(prefix + '.theme', theme);
      localStorage.setItem(prefix + '.assistantWidth', String(width));
      localStorage.setItem('spike.assistantSwitcher', draft); localStorage.setItem('spike.assistantConversations', String(count));
      localStorage.setItem('spike.assistantSwitcherCollapsed', String(collapsed));
    }, { prefix: brand.storagePrefix, draft, count, width, theme, collapsed });
    await page.setViewportSize(viewport); await page.reload();
    if (!await panel.isVisible()) await trigger.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(panel.getByRole('textbox')).toBeEnabled();
    await expect(panel).toHaveAttribute('data-switcher', draft);
    await page.mouse.move(0, 0);
    await page.waitForTimeout(300);
  };
  const measure = () => panel.evaluate(node => {
    const visibleChars = el => {
      const text = el.textContent, textNode = el.firstChild;
      if (!textNode || el.scrollWidth <= el.clientWidth) return { visible: text.length, total: text.length };
      const style = getComputedStyle(el), box = el.getBoundingClientRect();
      const context = document.createElement('canvas').getContext('2d'); context.font = style.font;
      const right = box.right - parseFloat(style.paddingRight) - context.measureText('…').width + 0.5;
      const range = document.createRange(); let visible = 0;
      for (let i = 0; i < text.length; i++) { range.setStart(textNode, i); range.setEnd(textNode, i + 1); if (range.getBoundingClientRect().right <= right) visible = i + 1; else break; }
      return { visible, total: text.length };
    };
    const rect = el => el.getBoundingClientRect();
    const transcript = node.querySelector('.assistant-transcript'), heading = node.querySelector('.panel-header h2');
    const list = node.querySelector('.assistant-switch-list'), rows = node.querySelector('.assistant-switch-rows'), tabs = node.querySelector('.assistant-switch-tabs');
    const result = { panelWidth: Math.round(rect(node).width), transcriptHeight: transcript.clientHeight, heading: { text: heading.textContent, ...visibleChars(heading) },
      switcherHeight: Math.round(rect(list ?? tabs).height), horizontalOverflow: node.scrollWidth > node.clientWidth };
    if (list) {
      const box = rows ? rect(rows) : null;
      result.rows = [...node.querySelectorAll('.assistant-switch-row')].map(row => ({ title: visibleChars(row.querySelector('.assistant-switch-title')), gist: visibleChars(row.querySelector('.assistant-switch-gist')),
        shown: rect(row).top >= box.top - 0.5 && rect(row).bottom <= box.bottom + 0.5, height: Math.round(rect(row).height) }));
      result.rowsScroll = rows ? rows.scrollHeight > rows.clientHeight : null;
      result.summary = node.querySelector('.assistant-switch-toggle').textContent;
      const summary = node.querySelector('.assistant-switch-summary');
      if (summary) result.summaryChars = visibleChars(summary);
    }
    if (tabs) {
      const box = rect(tabs.querySelector('.document-tabs'));
      result.tabs = [...tabs.querySelectorAll('.document-tab')].map(tab => ({ title: visibleChars(tab.querySelector('.assistant-switch-tab-title')), shown: rect(tab).left >= box.left - 1 && rect(tab).right <= box.right + 1, width: Math.round(rect(tab).width) }));
      result.overflowButton = tabs.querySelector('.document-tabs-overflow')?.textContent ?? null;
    }
    return result;
  });
  const results = [];
  const shoot = async (name, options) => {
    await setup(options);
    results.push({ name, ...options, ...(await measure()) });
    await page.screenshot({ path: `${OUT}/${name}.png`, mask: await mask() });
  };
  for (const draft of ['a', 'b']) {
    await shoot(`${draft}-1920x1080-light-560-5`, { draft, count: 5, width: 560, theme: 'light', viewport: { width: 1920, height: 1080 } });
    await shoot(`${draft}-1440x900-light-340-5`, { draft, count: 5, width: 340, theme: 'light', viewport: { width: 1440, height: 900 } });
    await shoot(`${draft}-1440x900-dark-340-8`, { draft, count: 8, width: 340, theme: 'dark', viewport: { width: 1440, height: 900 } });
    await shoot(`${draft}-640x900-dark-overlay-5`, { draft, count: 5, width: 340, theme: 'dark', viewport: { width: 640, height: 900 } });
    if (draft === 'a') await shoot('a-1440x900-light-340-5-collapsed', { draft, count: 5, width: 340, theme: 'light', viewport: { width: 1440, height: 900 }, collapsed: true });
  }
  // Every mark side by side in the dark theme: A scrolled by one row, B with its overflow menu open.
  await setup({ draft: 'a', count: 8, width: 340, theme: 'dark', viewport: { width: 1440, height: 900 } });
  await panel.locator('.assistant-switch-rows').evaluate(el => { el.scrollTop = el.querySelector('li').getBoundingClientRect().height; });
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/a-1440x900-dark-340-8-scrolled.png`, mask: await mask() });
  await setup({ draft: 'b', count: 8, width: 340, theme: 'dark', viewport: { width: 1440, height: 900 } });
  await panel.locator('.document-tabs-overflow').click();
  await expect(page.getByRole('menuitem').first()).toBeVisible();
  await page.screenshot({ path: `${OUT}/b-1440x900-dark-340-8-menu.png`, mask: await mask() });
  await page.keyboard.press('Escape');
  // One click switches the selection and the header title follows.
  await setup({ draft: 'a', count: 5, width: 340, theme: 'light', viewport: { width: 1440, height: 900 } });
  await panel.locator('.assistant-switch-row', { hasText: '회의록 요약' }).click();
  await expect(panel.locator('.panel-header h2')).toHaveText('회의록 요약');
  await expect(panel.locator('.assistant-switch-row[aria-current="true"]')).toHaveText(/회의록 요약/);
  const headingChars = () => panel.locator('.panel-header h2').evaluate(el => {
    const text = el.textContent, textNode = el.firstChild, style = getComputedStyle(el), box = el.getBoundingClientRect();
    const context = document.createElement('canvas').getContext('2d'); context.font = style.font;
    const right = box.right - parseFloat(style.paddingRight) - context.measureText('…').width + 0.5;
    const range = document.createRange(); let visible = 0;
    for (let i = 0; i < text.length; i++) { range.setStart(textNode, i); range.setEnd(textNode, i + 1); if (range.getBoundingClientRect().right <= right) visible = i + 1; else break; }
    return { visible: el.scrollWidth <= el.clientWidth ? text.length : visible, total: text.length };
  });
  await panel.locator('.assistant-switch-row', { hasText: '참고 자료 조사' }).click();
  results.push({ name: 'a-340-long-title-heading', heading: await headingChars() });
  await panel.getByRole('button', { name: '새 대화', exact: true }).click();
  await expect(panel.locator('.panel-header h2')).toHaveText('비서');
  await setup({ draft: 'b', count: 8, width: 340, theme: 'light', viewport: { width: 1440, height: 900 } });
  await panel.getByRole('tab', { name: /^보고서 변환/ }).click();
  await expect(panel.locator('.panel-header h2')).toHaveText('보고서 변환');
  // Hidden tabs stay reachable from the overflow menu; the full title and recent line are in the hover/focus tooltip.
  await panel.locator('.document-tabs-overflow').click();
  await page.getByRole('menuitem', { name: /문서 구조 점검/ }).click();
  await expect(panel.locator('.panel-header h2')).toHaveText('문서 구조 점검');
  await expect(panel.getByRole('tab', { name: /^문서 구조 점검/ })).toHaveAttribute('aria-selected', 'true');
  await setup({ draft: 'b', count: 5, width: 340, theme: 'light', viewport: { width: 1440, height: 900 } });
  await panel.locator('.document-tabs-overflow').click();
  await page.getByRole('menuitem', { name: /참고 자료 조사/ }).click();
  results.push({ name: 'b-340-long-title-heading', heading: await headingChars(), selectedTabWidth: await panel.locator('.document-tab[data-selected="true"]').evaluate(el => Math.round(el.getBoundingClientRect().width)) });
  await page.mouse.move(0, 0); await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/b-1440x900-light-340-5-long-selected.png`, mask: await mask() });
  await setup({ draft: 'b', count: 5, width: 340, theme: 'light', viewport: { width: 1440, height: 900 } });
  await panel.getByRole('tab', { name: /^보고서 변환/ }).focus();
  await expect(page.locator('[data-slot="tooltip-content"]').filter({ visible: true }).first()).toContainText('표 머리글을 두 줄로');
  await page.screenshot({ path: `${OUT}/b-1440x900-light-340-5-tooltip.png`, mask: await mask() });
  await page.evaluate(prefix => { for (const key of ['spike.assistantSwitcher', 'spike.assistantConversations', 'spike.assistantSwitcherCollapsed', prefix + '.assistantWidth']) localStorage.removeItem(key); localStorage.setItem(prefix + '.theme', 'light'); }, brand.storagePrefix);
  return results;
}
