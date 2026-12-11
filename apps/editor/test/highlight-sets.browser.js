// Highlight sets (#2020): Settings makes the sets, the tab row's highlighter chooses one per document
// or as a folder default, the command center chooses and turns off, and the words show in Edit and
// Read (not Source) without dirtying the document. The choice survives a reload; copy leaves it out.
// Matching rules and the per-block recalculation are covered by highlight-sets.test.ts.
// pnpm browser:test highlight-sets [--screenshots]
async (page, { openPath, expect, screenshots }) => {
  const origin = page.url().split('/').slice(0, 3).join('/');
  const initial = await (await page.request.get(`${origin}/api/document`, { headers: { Connection: "close" } })).json();
  const sep = initial.path.includes('\\') ? '\\' : '/';
  const root = initial.path.split(sep).slice(0, -4).join(sep);
  const file = name => [root, 'tmp', 'highlight-sets', name].join(sep);
  const hostChange = async data => {
    const response = await page.request.post(origin + '/api/highlight-sets', {headers:{Connection:'close',Origin:origin}, data});
    expect(response.status()).toBe(200);
    return response.json();
  };
  const isSnapshot = response => response.url().split('?')[0] === origin + '/api/highlight-sets' &&
    response.request().method() === 'GET' && response.ok();
  const check = (ok, message) => { if (!ok) throw Error(message); };
  // The comparison's header names the file's full local path; captures hide it.
  const shot = async (name, mask = []) => {
    if (!screenshots) return;
    await page.mouse.move(4, 500);
    const sidebar = page.locator('.sidebar');
    const maskColor = await sidebar.evaluate(node => getComputedStyle(node).getPropertyValue('--id-color-surface').trim());
    await page.screenshot({path: `tmp/highlight-sets-captures/${name}.png`, mask: [sidebar, ...mask], maskColor});
  };
  const configure = async (language, theme) => {
    await page.getByRole('button', {name:/^(Settings|설정)$/}).click();
    await page.getByTestId('ui-language').selectOption(language);
    await page.getByTestId('theme').selectOption(theme);
    await page.getByTestId('settings-dialog').locator('[data-slot="dialog-close"]').click();
    await expect(page.getByTestId('settings-dialog')).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
  };
  const legacy = { sets: [{ id: 'legacy', name: 'Device example', words: [{ text: 'SHALL NOT', color: 'red' }] }],
    documents: { [file('requirements.md')]: 'legacy' }, folders: {} };
  await page.evaluate(legacy => {
    localStorage.setItem('litzio.highlightSets.v1', JSON.stringify(legacy));
    for (const key of Object.keys(localStorage)) if (key.startsWith('litzio.highlightSets.v1.imported:')) localStorage.removeItem(key);
  }, legacy);
  await configure('en', 'light');
  await page.setViewportSize({width: 1440, height: 900});
  await openPath(page, file('requirements.md'));
  const editor = () => page.locator('[data-document-tab][data-active=true] .document-editor');
  const words = () => editor().locator('.highlight-word');
  const button = () => page.locator('section[data-focused="true"]').getByTestId('highlight-set-button');
  const menu = page.getByTestId('highlight-set-menu');
  const clean = async () => {
    await expect(page.getByTestId('status').locator('.document-status-dirty')).toHaveCount(0);
    check(await editor().evaluate(el => !el.editor.can().undo()), 'Highlights added an Undo step');
  };
  const opening = await editor().evaluate(el => JSON.stringify(el.editor.getJSON()));
  await expect(button()).toHaveAccessibleName('Highlights: off');
  await expect(words()).toHaveCount(0);

  // Manage sets… opens Settings at the new category; sets and words are made there.
  await button().click();
  await menu.getByRole('menuitem', {name:'Manage sets…'}).click();
  const settings = page.getByTestId('highlight-set-settings');
  await expect(settings).toBeVisible();
  await expect(page.getByRole('heading', {name:'Highlight sets', level:2})).toBeVisible();
  const addSet = async name => {
    await settings.getByRole('textbox', {name:'New set name'}).fill(name);
    await settings.getByRole('button', {name:'New set'}).click();
  };
  const section = name => settings.getByRole('region', {name, exact:true});
  const addWord = async (set, word, color) => {
    await section(set).getByRole('textbox', {name:'Word or phrase'}).fill(word);
    await section(set).getByRole('radio', {name:color}).check();
    await section(set).getByRole('button', {name:/^(Add|Change color)$/}).click();
    await expect(section(set).getByRole('textbox', {name:'Word or phrase'})).toHaveValue('');
  };
  const deviceImport = settings.getByRole('button', {name:'Import existing sets from this device'});
  await expect(deviceImport).toBeVisible();
  await shot('import-1440-light');
  if (screenshots) {
    await page.setViewportSize({width:1920,height:1080});
    await shot('import-1920-light');
    await page.getByRole('button', {name:'Appearance & language', exact:true}).click();
    await page.getByTestId('theme').selectOption('dark');
    await page.getByRole('button', {name:'Highlight sets', exact:true}).click();
    await shot('import-1920-dark');
    await page.getByRole('button', {name:'Appearance & language', exact:true}).click();
    await page.getByTestId('theme').selectOption('light');
    await page.getByRole('button', {name:'Highlight sets', exact:true}).click();
    await page.setViewportSize({width:1440,height:900});
  }
  await deviceImport.click();
  await expect(section('Device example').getByTestId('highlight-word')).toHaveText('SHALL NOT');
  await expect(deviceImport).toHaveCount(0);
  check(await page.evaluate(legacy => localStorage.getItem('litzio.highlightSets.v1') === JSON.stringify(legacy), legacy),
    'Import changed the old browser data');
  const addPreset = settings.getByRole('button', {name:'Add from built-in presets'});
  await addPreset.click();
  await expect(page.getByRole('menuitem', {name:'English standards'})).toBeVisible();
  await shot('presets-1440-light');
  await page.getByRole('menuitem', {name:'English standards'}).click();
  const standard = section('English standards');
  await expect(standard.getByText('shall not', {exact:true})).toBeVisible();
  const exported = page.waitForEvent('download');
  await standard.getByRole('button', {name:'Export set'}).click();
  const download = await exported;
  const chooseLargeFile = () => settings.locator('input[type=file]').evaluate(input => {
    const files = new DataTransfer();
    files.items.add(new File([new Uint8Array(1024 * 1024 + 1)], 'oversize.json', {type:'application/json'}));
    input.files = files.files;
    input.dispatchEvent(new Event('change', {bubbles:true}));
  });
  const fileErrorCard = page.getByTestId('settings-dialog').getByRole('listitem').filter({hasText:'Could not read the highlight set file.'});
  const fileError = fileErrorCard.getByRole('alert');
  const sizeError = 'Choose a UTF-8 JSON file under 1 MB.';
  await chooseLargeFile();
  await expect(fileError).toContainText(sizeError);
  await fileErrorCard.getByRole('button', {name:'Dismiss notification'}).click();
  await expect(fileError).toHaveCount(0);
  await chooseLargeFile();
  await expect(fileError).toContainText(sizeError);
  await expect(standard).toBeVisible();
  const fileChooser = page.waitForEvent('filechooser');
  await settings.getByRole('button', {name:'Import set from file'}).click();
  await (await fileChooser).setFiles(await download.path());
  const copy = section('English standards (2)');
  await expect(copy.getByText('shall not', {exact:true})).toBeVisible();
  await expect(fileError).toHaveCount(0);
  await copy.getByRole('button', {name:'Color of shall not: Red'}).click();
  await page.locator('.highlight-color-popover').getByRole('radio', {name:'Green'}).click();
  await expect(copy.getByRole('button', {name:'Color of shall not: Green'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(standard.getByRole('button', {name:'Color of shall not: Red'})).toBeVisible();
  if (screenshots) {
    await page.getByRole('button', {name:'Appearance & language', exact:true}).click();
    await page.getByTestId('theme').selectOption('dark');
    await page.getByRole('button', {name:'Highlight sets', exact:true}).click();
    await addPreset.click();
    await shot('presets-1440-dark');
    await page.keyboard.press('Escape');
    await page.getByRole('button', {name:'Appearance & language', exact:true}).click();
    await page.getByTestId('theme').selectOption('light');
    await page.getByRole('button', {name:'Highlight sets', exact:true}).click();
  }
  await addSet('Requirements');
  for (const [word, color] of [['shall', 'Violet'], ['must', 'Green'], ['해야 한다', 'Red'], ['Shall', 'Blue']]) await addWord('Requirements', word, color);
  await expect(section('Requirements').getByTestId('highlight-word')).toHaveCount(3);
  await expect(section('Requirements').getByRole('button', {name:'Color of shall: Blue'})).toBeVisible();
  await addSet('Contract');
  await addWord('Contract', '위약금', 'Red');

  // Two tabs save in turn: neither loses the other's sets, and each shows the other's change.
  const other = await page.context().newPage();
  try {
    await other.goto(page.url());
    await other.getByRole('button', {name:/^Settings$/}).click();
    await other.getByRole('button', {name:'Highlight sets'}).click();
    const otherSettings = other.getByTestId('highlight-set-settings');
    await expect(otherSettings.getByRole('region', {name:'Contract'})).toBeVisible();
    await otherSettings.getByRole('textbox', {name:'New set name'}).fill('Review');
    await otherSettings.getByRole('button', {name:'New set'}).click();
    await page.bringToFront();
    await expect(section('Review')).toBeVisible();
    await addWord('Contract', '해지', 'Amber');
    await other.bringToFront();
    await other.reload();
    await other.getByRole('button', {name:/^Settings$/}).click();
    await other.getByRole('button', {name:'Highlight sets'}).click();
    for (const name of ['Requirements', 'Contract', 'Review']) await expect(otherSettings.getByRole('region', {name})).toBeVisible();
    await expect(otherSettings.getByRole('region', {name:'Contract'}).getByTestId('highlight-word')).toHaveCount(2);
    // Both Rename forms start at the same revision, even if the second window polls before submitting.
    await page.bringToFront();
    await section('Requirements').getByRole('button', {name:'Rename'}).click();
    await settings.getByRole('textbox', {name:'Set name', exact:true}).fill('First saved name');
    await other.bringToFront();
    await otherSettings.getByRole('region', {name:'Requirements'}).getByRole('button', {name:'Rename'}).click();
    const draft = otherSettings.getByRole('textbox', {name:'Set name', exact:true});
    await draft.fill('Second window draft');
    await page.bringToFront();
    await settings.getByRole('button', {name:'Done'}).click();
    await expect(section('First saved name')).toBeVisible();
    await other.bringToFront();
    await expect(otherSettings.getByRole('region', {name:'First saved name'})).toBeVisible();
    const conflict = other.waitForResponse(response => response.url() === origin + '/api/highlight-sets' &&
      response.request().method() === 'POST' && response.status() === 409);
    await otherSettings.getByRole('button', {name:'Done'}).click();
    await conflict;
    await expect(other.getByTestId('settings-dialog').getByRole('alert')).toContainText('Highlight settings changed elsewhere');
    await expect(draft).toHaveValue('Second window draft');
    await expect(section('First saved name')).toBeVisible();
    await draft.fill('Requirements');
    await otherSettings.getByRole('button', {name:'Done'}).click();
    await expect(otherSettings.getByRole('heading', {name:'Requirements', exact:true})).toBeVisible();
    await other.getByTestId('settings-dialog').locator('[data-slot="dialog-close"]').click();
    await openPath(other, file('requirements.md'));
    const theirHighlighter = other.locator('section[data-focused="true"]').getByTestId('highlight-set-button');
    const catalog = await hostChange({action:'read'});
    await hostChange({action:'apply',path:file('requirements.md'),choice:catalog.sets.find(set => set.name === 'Contract').id});
    await expect(theirHighlighter).toHaveAccessibleName('Highlights: Contract');
    const {receipt} = await hostChange({action:'apply',path:file('requirements.md'),choice:null});
    await expect(theirHighlighter).toHaveAccessibleName('Highlights: off');
    // Re-enter A with the revision it will use for the next confirmed write.
    const refreshed = page.waitForResponse(async response => isSnapshot(response) &&
      (await response.json()).revision === receipt.revision);
    await page.bringToFront();
    await refreshed;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  } finally { await other.close(); }
  await expect(section('Requirements')).toBeVisible();
  await section('Review').getByRole('button', {name:'Delete set'}).click();
  await page.getByRole('dialog').getByRole('button', {name:'Delete set'}).click();
  await expect(section('Review')).toHaveCount(0);
  await shot('settings-1440-light');
  await page.getByTestId('settings-dialog').locator('[data-slot="dialog-close"]').click();

  // The tab row chooses a set for this document; words show in Edit with their colors, not in code.
  await button().click();
  await menu.getByRole('menuitemradio', {name:'Requirements'}).click();
  await expect(button()).toHaveAccessibleName('Highlights: Requirements');
  await expect(button()).toContainText('Requirements');
  const shown = () => words().evaluateAll(nodes => nodes.map(node => `${node.textContent}:${node.dataset.highlight}`));
  await expect.poll(shown).toEqual([
    'shall:blue', 'SHALL:blue', 'must:green', '해야 한다:red', 'shall:blue',
    ...Array.from({length: 12}, () => ['shall:blue', 'must:green']).flat(),
  ]);
  const style = await words().first().evaluate(node => ({ color: getComputedStyle(node).color, weight: getComputedStyle(node).fontWeight,
    token: (() => { const probe = document.createElement('span'); probe.style.color = 'var(--id-color-highlight-blue)'; document.body.append(probe); const value = getComputedStyle(probe).color; probe.remove(); return value; })() }));
  check(style.color === style.token && style.weight === '650', `highlight style ${JSON.stringify(style)}`);
  await clean();
  check(await editor().evaluate(el => JSON.stringify(el.editor.getJSON())) === opening, 'Highlights changed the document');
  // Copy serializes the document, never the decorations.
  const copied = await editor().evaluate(el => { const { view } = el.editor; return view.serializeForClipboard(view.state.doc.slice(0, view.state.doc.content.size)).dom.innerHTML; });
  check(copied.includes('SHALL') && !/highlight/i.test(copied), 'Copied HTML carries highlights');
  await shot('document-1440-light');
  await button().click();
  await expect(menu.getByRole('menuitemradio', {name:'Requirements'})).toHaveAttribute('aria-checked', 'true');
  await shot('menu-1440-light');

  // Check highlight transactions after the response has reached the editor.
  await page.keyboard.press('Escape');
  await editor().evaluate(el => {
    const key = el.editor.state.plugins.find(plugin => /^highlightSets\$\d*$/.test(plugin.key)).key;
    el.highlightTransactions = 0;
    el.recordHighlight = ({transaction}) => { if (transaction.getMeta(key)) el.highlightTransactions++; };
    el.editor.on('transaction', el.recordHighlight);
  });
  const poll = await page.waitForResponse(isSnapshot);
  expect(await poll.finished()).toBeNull();
  expect(await editor().evaluate(el => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(el.highlightTransactions)))))).toBe(0);
  await hostChange({action:'apply',path:file('requirements.md'),choice:'off'});
  await expect(words()).toHaveCount(0);
  expect(await editor().evaluate(el => {
    el.editor.off('transaction', el.recordHighlight);
    return el.highlightTransactions;
  })).toBe(1);
  const external = await hostChange({action:'read'});
  await hostChange({action:'apply',path:file('requirements.md'),choice:external.sets.find(set => set.name === 'Requirements').id});
  await expect(words()).toHaveCount(29);
  await clean();
  await button().click();

  // Default for this folder turns the set on for the folder's other documents.
  await menu.getByRole('menuitemcheckbox', {name:'Default for this folder'}).click();
  await openPath(page, file('other.md'));
  await expect(button()).toHaveAccessibleName('Highlights: Requirements (folder default)');
  await expect(words()).toHaveCount(1);
  await button().click();
  await expect(menu.getByText('Folder default', {exact:true})).toBeVisible();
  await menu.getByRole('menuitemradio', {name:'Off'}).click();
  await expect(words()).toHaveCount(0);
  await expect(button()).toHaveAccessibleName('Highlights: off');
  await button().click();
  await shot('folder-default-1440-light');
  await menu.getByRole('menuitem', {name:'Use folder default'}).click();
  await expect(button()).toHaveAccessibleName('Highlights: Requirements (folder default)');
  await button().click();
  await menu.getByRole('menuitemradio', {name:'Off'}).click();
  await expect(words()).toHaveCount(0);

  // Both choices survive a reload; Read shows the words and Source does not.
  await page.reload();
  await openPath(page, file('requirements.md'));
  await expect(words()).toHaveCount(29);
  await page.getByTestId('view-read').filter({visible:true}).click();
  await expect(words()).toHaveCount(29);
  await page.getByTestId('view-source').filter({visible:true}).click();
  await expect(page.locator('[data-document-tab][data-active=true] .highlight-word').filter({visible:true})).toHaveCount(0);
  await expect(page.locator('[data-document-tab][data-active=true]').getByTestId('source-view')).toContainText('SHALL');
  await page.getByTestId('view-visual').filter({visible:true}).click();
  await openPath(page, file('other.md'));
  await expect(button()).toHaveAccessibleName('Highlights: off');
  await expect(words()).toHaveCount(0);

  // The command center chooses another set and turns highlights off.
  await openPath(page, file('requirements.md'));
  const command = async label => {
    await page.keyboard.press('Control+Slash');
    const center = page.getByRole('dialog', {name:'Command center', exact:true});
    await center.getByRole('combobox').fill('> ' + label);
    await center.getByRole('option', {name:label, exact:true}).click();
    await center.waitFor({state:'detached'});
  };
  await expect(editor()).toBeVisible();
  await command('Highlight set: Contract');
  await expect.poll(shown).toEqual(['위약금:red']);
  await command('Turn off highlights');
  await expect(words()).toHaveCount(0);
  await button().click();
  await menu.getByRole('menuitemradio', {name:'Requirements'}).click();
  await expect(words()).toHaveCount(29);
  await clean();

  // The selection toolbar adds a selected word to the current set; its Popover keeps the selection.
  const select = text => editor().evaluate((el, text) => {
    let at;
    el.editor.state.doc.descendants((node, pos) => { if (at === undefined && node.isText && node.text.includes(text)) at = pos + node.text.indexOf(text); });
    el.editor.commands.setTextSelection({ from: at, to: at + text.length });
    el.editor.view.focus();
  }, text);
  await select('confirm');
  await page.getByTestId('highlight-word-button').click();
  const popover = page.getByTestId('highlight-word-popover');
  await expect(popover).toContainText('confirm');
  await popover.getByRole('radio', {name:'Teal'}).click();
  await expect(popover.getByRole('radio', {name:'Teal'})).toBeChecked();
  await expect.poll(async () => (await shown()).filter(item => item.startsWith('confirm'))).toEqual(['confirm:teal']);
  await expect(page.getByTestId('selection-toolbar')).toBeVisible();
  check(await editor().evaluate(el => el.editor.state.doc.textBetween(el.editor.state.selection.from, el.editor.state.selection.to)) === 'confirm', 'Highlighting moved the selection');
  await shot('toolbar-1440-light');
  await popover.getByRole('button', {name:'Remove highlight'}).click();
  await expect.poll(async () => (await shown()).some(item => item.startsWith('confirm'))).toBe(false);
  await popover.getByRole('radio', {name:'Teal'}).click();
  await expect(popover.getByRole('radio', {name:'Teal'})).toBeChecked();
  await page.keyboard.press('Escape');
  await clean();

  // A highlighted word's context menu changes its color or removes it; Shift+F10 reaches the same group.
  const blockMenu = page.getByRole('menu', {name:'Block actions'});
  await words().filter({hasText:/^must$/}).first().click({button:'right'});
  await expect(blockMenu.getByRole('menuitem').first()).toHaveAccessibleName('Change color of “must”');
  await shot('word-menu-1440-light');
  await blockMenu.getByRole('menuitem', {name:'Change color of “must”'}).click();
  const colors = page.getByRole('menu', {name:'Highlight color'});
  await expect(colors.getByRole('menuitemradio', {name:'Green'})).toHaveAttribute('aria-checked', 'true');
  await colors.getByRole('menuitemradio', {name:'Red'}).click();
  await expect.poll(async () => [...new Set((await shown()).filter(item => item.startsWith('must')))]).toEqual(['must:red']);
  await words().filter({hasText:/^must$/}).first().click({button:'right'});
  await blockMenu.getByRole('menuitem', {name:'Remove “must” from highlights'}).click();
  await expect(words().filter({hasText:/^must$/})).toHaveCount(0);
  await select('shall');
  await editor().evaluate(el => el.editor.commands.setTextSelection(el.editor.state.selection.from + 2));
  await page.keyboard.press('Shift+F10');
  await expect(blockMenu.getByRole('menuitem', {name:'Change color of “shall”'})).toBeVisible();
  await page.keyboard.press('Escape');
  await clean();

  // The comparison before saving shows the same highlights.
  await select('every fault');
  await page.keyboard.type('every recorded fault');
  await page.locator('section[data-focused="true"]').getByRole('button', {name:'File actions', exact:true}).click();
  await page.getByRole('menuitem', {name:'Changes before saving', exact:true}).click();
  const comparison = page.getByTestId('save-comparison');
  await expect(comparison.locator('.highlight-word').first()).toBeVisible();
  await shot('compare-1440-light', [comparison.getByText(/requirements\.md$/)]);
  await page.keyboard.press('Escape');
  await comparison.waitFor({state:'detached'});
  await editor().evaluate(el => { el.editor.commands.undo(); });
  await clean();

  // Dark, the main 1920 screen and the 640 minimum: the button never covers Save or the file actions.
  const fits = () => page.evaluate(() => {
    const row = document.querySelector('section[data-focused="true"] .top-bar-actions');
    const rect = node => node.getBoundingClientRect();
    const own = row.querySelector('[data-testid="highlight-set-button"]');
    const others = [...row.querySelectorAll('button')].filter(node => node !== own && node.checkVisibility());
    const r = rect(own);
    return r.right <= innerWidth && others.every(node => { const o = rect(node); return o.right <= r.left || o.left >= r.right; });
  });
  await configure('en', 'dark');
  await openPath(page, file('requirements.md'));
  await shot('document-1440-dark');
  await button().click();
  await shot('menu-1440-dark');
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name:/^Settings$/}).click();
  await page.getByRole('button', {name:'Highlight sets'}).click();
  await shot('settings-1440-dark');
  await page.setViewportSize({width: 1920, height: 1080});
  await shot('settings-1920-dark');
  await page.getByTestId('settings-dialog').locator('[data-slot="dialog-close"]').click();
  await page.setViewportSize({width: 1920, height: 1080});
  await openPath(page, file('requirements.md'));
  check(await fits(), '1920 tab row overlaps');
  await shot('document-1920-dark');
  await configure('ko', 'dark');
  await page.getByRole('tab', {name:/requirements\.md/}).click();
  await page.setViewportSize({width: 640, height: 900});
  await expect(button()).toHaveAccessibleName('강조: Requirements');
  await expect(button().locator('.highlight-set-name')).toHaveCount(0);
  await expect(button().locator('.highlight-swatch')).toHaveCount(3);
  check(await fits(), '640 tab row overlaps');
  await shot('document-640-dark-ko');
  await button().click();
  await shot('menu-640-dark-ko');
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name:'설정', exact:true}).click();
  await page.getByRole('button', {name:'강조 세트', exact:true}).click();
  const narrowPreset = settings.getByRole('button', {name:'기본 제공 세트에서 추가'});
  await narrowPreset.click();
  await expect(page.getByRole('menuitem', {name:'영문 표준 문서'})).toBeInViewport({ratio:1});
  await shot('presets-640-dark-ko');
  await page.keyboard.press('Escape');
  await expect(settings.getByRole('button', {name:'파일에서 세트 가져오기'})).toBeInViewport({ratio:1});
  await section('English standards').getByRole('button', {name:'세트 내보내기'}).scrollIntoViewIfNeeded();
  await expect(section('English standards').getByRole('button', {name:'세트 내보내기'})).toBeInViewport({ratio:1});
  await page.getByTestId('settings-dialog').locator('[data-slot="dialog-close"]').click();

  // Deleting a set turns it off wherever it was chosen or a folder default.
  await page.setViewportSize({width: 1440, height: 900});
  await configure('en', 'light');
  await button().click();
  await menu.getByRole('menuitem', {name:'Manage sets…'}).click();
  await section('Requirements').getByRole('button', {name:'Delete set'}).click();
  await page.getByRole('dialog').getByRole('button', {name:'Delete set'}).click();
  await expect(section('Requirements')).toHaveCount(0);
  await page.getByTestId('settings-dialog').locator('[data-slot="dialog-close"]').click();
  await expect(words()).toHaveCount(0);
  await expect(button()).toHaveAccessibleName('Highlights: off');
  await clean();

  // A PDF uses the same folder and file choices, including when pdf.js rebuilds its text layer.
  const {receipt: {after: {set: pdfSet}}} = await hostChange({ action: 'create', name: 'PDF phrases', words: [
    {text:'pdf', color:'red'}, {text:'pdf text', color:'teal'}, {text:'lectable', color:'amber'},
  ] });
  await hostChange({action:'create', name:'PDF alternate', words:[{text:'selectable', color:'blue'}]});
  await hostChange({action:'folder', path:file('requirements.md'), fromDocument:true, choice:pdfSet.id});
  const pdfTab = page.getByRole('tab', {name:'reading.pdf', exact:true});
  const pdf = page.locator('.pdf-viewer:visible');
  const openPdf = async () => {
    await page.getByTestId('sidebar').getByRole('treeitem').filter({hasText:'reading.pdf'}).dblclick();
    await expect(pdfTab).toHaveAttribute('aria-selected', 'true');
    await expect(pdf.locator('.textLayer').first()).toContainText('Selectable PDF text');
  };
  const pdfMatches = (number = 1) => pdf.evaluate((viewer, number) => {
    const layer = viewer.querySelector(`[data-pdf-page="${number}"] .textLayer`);
    return [...(CSS.highlights ?? [])].filter(([name]) => name.startsWith('litzio-pdf-')).flatMap(([name, ranges]) =>
      [...ranges].filter(range => layer?.contains(range.startContainer)).map(range =>
        `${range.startContainer.textContent.slice(range.startOffset, range.endOffset)}:${name.slice('litzio-pdf-'.length)}`));
  }, number);
  await openPdf();
  await expect(button()).toHaveAccessibleName('Highlights: PDF phrases (folder default)');
  await expect.poll(() => pdfMatches()).toEqual(['PDF text:teal']);
  await shot('pdf-1440-light');
  if (screenshots) {
    await configure('en', 'dark');
    await pdfTab.click();
    await expect.poll(() => pdfMatches()).toEqual(['PDF text:teal']);
    await button().click();
    await shot('pdf-menu-1440-dark');
    await page.keyboard.press('Escape');
  }

  await button().click();
  await menu.getByRole('menuitemradio', {name:'PDF alternate'}).click();
  await expect.poll(() => pdfMatches()).toEqual(['Selectable:blue']);
  const nextPage = pdf.getByRole('spinbutton', {name:'Page', exact:true});
  await nextPage.fill('2');
  await nextPage.press('Enter');
  await expect(nextPage).toHaveValue('2');
  const secondPage = pdf.locator('[data-pdf-page="2"]');
  const beforeZoom = await secondPage.getAttribute('data-scale');
  await pdf.getByRole('button', {name:'Zoom in', exact:true}).click();
  await expect(secondPage).not.toHaveAttribute('data-scale', beforeZoom);
  await expect.poll(() => pdfMatches(2)).toEqual(['Selectable:blue']);

  await command('Turn off highlights');
  await expect(button()).toHaveAccessibleName('Highlights: off');
  await expect.poll(() => pdfMatches(2)).toEqual([]);
  await page.getByRole('button', {name:'Close reading.pdf', exact:true}).click();
  await openPdf();
  await expect(button()).toHaveAccessibleName('Highlights: off');
  await expect.poll(() => pdfMatches()).toEqual([]);
  await command('Highlight set: PDF phrases');
  await expect.poll(() => pdfMatches()).toEqual(['PDF text:teal']);
  const text = pdf.locator('[data-pdf-page="1"] .textLayer').getByText('Selectable PDF text', {exact:true});
  const center = await text.evaluate(span => {
    const range = document.createRange();
    range.setStart(span.firstChild, 'Selectable PDF '.length);
    range.setEnd(span.firstChild, 'Selectable PDF text'.length);
    const rect = range.getBoundingClientRect();
    return {x:rect.x + rect.width / 2, y:rect.y + rect.height / 2};
  });
  await page.mouse.dblclick(center.x, center.y);
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('text');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.keyboard.press('ControlOrMeta+C');
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('text');

  if (screenshots) {
    await configure('ko', 'dark');
    await pdfTab.click();
    await page.setViewportSize({width:640, height:900});
    await expect(button()).toHaveAccessibleName('강조: PDF phrases');
    await expect.poll(() => pdfMatches()).toEqual(['PDF text:teal']);
    await expect(button().locator('.highlight-set-name')).toHaveCount(0);
    check(await fits(), '640 PDF tab row overlaps');
    await shot('pdf-640-dark-ko');
    await page.setViewportSize({width:1440, height:900});

    const colors = ['blue', 'green', 'teal', 'violet', 'pink', 'amber', 'red', 'gray'];
    await hostChange({action:'update', id:pdfSet.id, words:colors.map(color => ({text:color, color}))});
    await expect.poll(async () => (await pdfMatches()).sort()).toEqual(
      ['PDF text:teal', ...colors.map(color => `${color[0].toUpperCase()}${color.slice(1)}:${color}`)].sort());
    await shot('pdf-1440-dark');
  }

  return { highlighted: 29 };
}
