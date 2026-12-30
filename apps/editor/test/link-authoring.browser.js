// Run with pnpm browser:test link-authoring.
// Adds, retargets, relabels and removes ordinary links through the selection toolbar, saves and
// reloads a real file, and checks that cross-references stay read-only and invalid links fail
// closed. The file is a scratch copy under the repository's ignored tmp/ directory; prepare it
// first (see docs/test/TEST_GUIDE.md). The scenario writes that copy only.
async (page, { closeSettingsDialog, openPath, openFolderPicker, screenshots, expect }) => {
  page.setDefaultTimeout(15000);
  const problems = [];
  page.on('console', message => { if (message.type() === 'error') problems.push(message.text()); });
  await page.unrouteAll();
  await page.reload();
  await page.locator('[data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});

  const origin = page.url().split('/').slice(0, 3).join('/');
  const defaultPath = (await (await page.request.get(`${origin}/api/document`, { headers: { Connection: "close" } })).json()).path;
  const separator = defaultPath.includes('\\') ? '\\' : '/';
  const root = defaultPath.split(separator).slice(0, -4).join(separator);
  const file = [root, 'tmp', 'link-authoring', 'links.md'].join(separator);
  const markdown = async () => {
    const response = await page.request.get(`${origin}/document/links.md?path=${encodeURIComponent(file)}`, { headers: { Connection: "close" } });
    if (response.status() !== 200) throw new Error(`Prepare ${file} first`);
    return (await response.text()).replaceAll('\r\n', '\n');
  };
  const open = async () => {
    await page.reload();
    await page.locator('[data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
    await openPath(page, file);
  };
  const editor = page.locator('[data-document-tab][data-active=true]').getByTestId('document-editor');
  // Focus synchronously before setting the engine selection. Tiptap's chain().focus() queues
  // an animation frame, leaving a window where a native focus/selectionchange can read an old
  // DOM caret back into the engine before the requested range has reached the DOM (#343).
  const select = async (text, step) => {
    const expected = await page.evaluate(needle => {
      const instance = document.querySelector('[data-document-tab][data-active=true] .ProseMirror').editor;
      let range;
      instance.state.doc.descendants((node, position) => {
        if (range || !node.isText) return;
        const index = node.text.indexOf(needle);
        if (index >= 0) range = { from: position + index, to: position + index + needle.length };
      });
      if (!range) throw new Error(`text not found: ${needle}`);
      const { node } = instance.view.domAtPos(range.from);
      (node instanceof Element ? node : node.parentElement)?.scrollIntoView({block:'nearest'});
      instance.view.focus();
      instance.commands.setTextSelection(range);
      return [range.from, range.to];
    }, text);
    // #337: CI once never showed the toolbar here. Report the focus state instead of waiting out the test.
    await page.getByTestId('selection-toolbar').waitFor().catch(async error => {
      const state = await page.evaluate(() => {
        const instance = document.querySelector('[data-document-tab][data-active=true] .ProseMirror').editor;
        const { from, to } = instance.state.selection;
        const dom = getSelection();
        return { activeElement: document.activeElement?.outerHTML.slice(0, 80), editorFocused: instance.view.hasFocus(),
          documentFocused: document.hasFocus(), selection: [from, to], linkForms: document.querySelectorAll('[data-testid="link-form"]').length,
          selectedText: instance.state.doc.textBetween(from, to), domText: dom?.toString(), domCollapsed: dom?.isCollapsed };
      });
      throw new Error(`Selection toolbar missing at ${step} for "${text}" (expected ${JSON.stringify(expected)}): ${JSON.stringify(state)}`, { cause: error });
    });
  };
  const setLink = async (text, url) => {
    await select(text, 'set invalid-save link');
    await page.keyboard.press("Control+Quote");
    await page.getByTestId('link-url').fill(url);
    await page.getByTestId('link-apply').click();
    await page.getByTestId('link-form').waitFor({state:'detached'});
  };

  const before = await markdown();
  if (!before.includes('See [OpenAI](https://openai.com)') || before.includes('research')) {
    throw new Error('Scratch document is not a fresh links.md copy');
  }
  const result = {};
  if (!screenshots) {
    await openFolderPicker(page);
    await page.getByTestId('folder-path').fill([root, 'tmp', 'link-authoring'].join(separator));
    await page.getByTestId('folder-open').click();
    await page.getByRole('treeitem', {name:'relative.md', exact:true}).click();
    const note = editor.getByRole('link', {name:'nearby note'});
    const target = page.getByRole('tab', {name:'Nearby note.md', exact:true});
    await note.hover();
    await expect(note).toHaveCSS('cursor', 'text');
    await page.keyboard.down('Control');
    await expect(note).toHaveCSS('cursor', 'pointer');
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await expect(note).toHaveCSS('cursor', 'text');
    await note.hover();
    await expect(note).toHaveCSS('cursor', 'pointer');
    await page.keyboard.up('Control');
    await expect(note).toHaveCSS('cursor', 'text');
    await note.click();
    await expect(target).toHaveCount(0);
    await note.click({modifiers:['ControlOrMeta']});
    await expect(target).toHaveAttribute('aria-selected', 'true');
    const linkSourceTab = page.getByRole('tab', {name:'relative.md', exact:true});
    await linkSourceTab.click();
    await select('nearby note', 'open relative URL from the link form');
    await page.keyboard.press('Control+Quote');
    await page.getByTestId('link-open').click();
    await expect(target).toHaveAttribute('aria-selected', 'true');
    await linkSourceTab.click();
    await page.getByTestId('link-cancel').click();
    await page.getByTestId('view-read').click();
    await expect(editor.locator('.ProseMirror')).toHaveAttribute('contenteditable', 'false');
    await note.hover();
    await expect(note).toHaveCSS('cursor', 'pointer');
    await note.press('Enter');
    await expect(target).toHaveAttribute('aria-selected', 'true');
    await linkSourceTab.click();
    // Links inside an endnote follow the same Read gestures as the body's (#3045).
    const endnoteFile = editor.getByRole('link', {name:'Endnote file', exact:true});
    const endnoteSection = editor.getByRole('link', {name:'endnote section', exact:true});
    await endnoteFile.hover();
    await expect(endnoteFile).toHaveCSS('cursor', 'pointer');
    for (const activate of [link => link.click(), link => link.press('Enter')]) {
      await activate(endnoteSection);
      await expect(editor.getByTestId('link-target-outline')).toBeVisible();
      await expect(editor.getByTestId('link-target-outline')).toHaveCount(0);
      await activate(endnoteFile);
      await expect(target).toHaveAttribute('aria-selected', 'true');
      await linkSourceTab.click();
    }
    await editor.getByRole('link', {name:'missing note'}).click();
    const notification = page.locator('.notification-auto');
    await expect(notification.getByText('The linked file is missing or unavailable: missing.md', {exact:true})).toBeVisible();
    await notification.getByRole('button', {name:'Dismiss error', exact:true}).click();
    for (const name of ['relative.md', 'Nearby note.md']) await page.getByRole('button', {name:`Close ${name}`, exact:true}).click();
    await page.getByTestId('folder').getByRole('button', {name:'More actions', exact:true}).first().click();
    await page.getByRole('menuitem', {name:'Close folder', exact:true}).click();
    await expect(page.getByTestId('folder')).toHaveCount(0);
    await openPath(page, [root, 'tmp', 'link-authoring', 'chapter', 'standalone.md'].join(separator));
    const reportLink = editor.getByRole('link', {name:'report'});
    await reportLink.hover();
    await expect(page.locator('iframe.html-viewer')).toHaveCount(0);
    await reportLink.click({modifiers:['ControlOrMeta']});
    await expect(page.frameLocator('iframe[title="Test report.html"]').getByRole('heading', {name:'Linked report'})).toBeVisible();
    await page.getByRole('tab', {name:'standalone.md', exact:true}).click({button:'right'});
    const detached = page.waitForEvent('popup');
    await page.getByRole('menuitem', {name:'Move to new window', exact:true}).click();
    const child = await detached;
    try {
      await child.getByRole('link', {name:'note', exact:true}).click({modifiers:['ControlOrMeta']});
      await expect(target).toHaveAttribute('aria-selected', 'true');
    } finally { await child.close(); }
    for (const name of ['Test report.html', 'Nearby note.md']) await page.getByRole('button', {name:`Close ${name}`, exact:true}).click();
  }
  await open();
  result.linkParagraphEditable = await editor.locator('p.paragraph', {hasText: 'OpenAI'}).count() === 1;
  // {eq} reference paragraphs are editable since cross-reference authoring.
  result.crossReferenceEditable = await editor.locator('p.paragraph [data-testid="cross-reference"][data-label="eq-a"]').count() === 1;

  await select('OpenAI', 'capture link form');
  await page.keyboard.press("Control+Quote");
  if (screenshots) {
    for (const width of [1440, 640]) {
      await page.setViewportSize({width, height:900});
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      await page.screenshot({path:`tmp/in-document-links-1956/link-en-${width}.png`});
    }
    await page.setViewportSize({width:1280, height:720});
  }

  // #790: an unapplied URL belongs to the same draft/work-loss path as source properties.
  const applied = () => editor.locator('.ProseMirror').evaluate(el => JSON.stringify(el.editor.getJSON()));
  const appliedBeforeDraft = await applied();
  const linkTab = await page.getByRole('tab', {name:'links.md',exact:true}).getAttribute('id');
  await page.getByTestId('link-url').fill('https://example.com/unapplied');
  await editor.locator('p.paragraph', {hasText:'A plain paragraph'}).click({position:{x:4,y:4}});
  expect(await page.getByTestId('link-url').inputValue(), 'Outside click retains URL').toBe('https://example.com/unapplied');
  expect(await applied()).toBe(appliedBeforeDraft);
  await page.keyboard.press('Control+Quote');
  expect(await page.getByTestId('link-url').inputValue(), 'Shortcut re-entry keeps original draft').toBe('https://example.com/unapplied');
  await page.getByTestId('draft-indicator').waitFor();
  expect(await page.getByTestId('draft-indicator').getAttribute('aria-label')).toBe('Unapplied draft. Save and Source include applied content only. Unapplied edit drafts stay unsaved until you apply them.');
  expect(await page.evaluate(() => { const event = new Event('beforeunload',{cancelable:true}); window.dispatchEvent(event); return event.defaultPrevented; })).toBe(true);
  await page.getByTestId('save').click();
  await page.locator('[data-testid="status"][data-operation^="saved"]').waitFor();
  expect(await markdown()).not.toContain('unapplied');
  expect(await page.getByTestId('status').innerText()).toBe('Unsaved changes');
  await page.getByTestId('view-source').click();
  const source = page.locator('[data-document-tab][data-active=true]').getByTestId('source-view');
  await source.waitFor();
  expect(await source.innerText()).not.toContain('unapplied');
  expect(await page.getByTestId('link-form').count()).toBe(0);
  await page.getByTestId('view-visual').click();
  expect(await page.getByTestId('link-url').inputValue()).toBe('https://example.com/unapplied');
  await page.getByRole('tab',{name:'technical-document.md',exact:true}).click();
  expect(await page.getByTestId('link-form').count()).toBe(0);
  await page.locator(`#${linkTab}`).click();
  expect(await page.getByTestId('link-url').inputValue()).toBe('https://example.com/unapplied');
  expect(await page.getByTestId('link-url').evaluate(el => el === document.activeElement), 'Returning tab does not autofocus the retained draft').toBe(false);
  const closeLink = page.getByRole('button',{name:'Close links.md',exact:true});
  await closeLink.click();
  const closeGuard = page.getByRole('dialog',{name:'Save changes to “links.md”?',exact:true});
  await expect(closeGuard).toContainText("Unapplied property drafts won't be saved.");
  await closeGuard.getByRole('button',{name:'Cancel',exact:true}).click();
  await closeGuard.waitFor({state:'detached'});
  await expect(closeLink).toBeFocused();
  expect(await page.getByTestId('link-url').inputValue()).toBe('https://example.com/unapplied');
  await page.getByTestId('link-cancel').click();
  expect(await applied()).toBe(appliedBeforeDraft);
  await page.getByTestId('draft-indicator').waitFor({state:'detached'});
  result.explicitDraftLifecycle = true;

  // Editing before a retained link must not shift Apply onto different text.
  await select('OpenAI', 'mapped link');
  await page.keyboard.press('Control+Quote');
  await page.getByTestId('link-url').fill('https://example.com/mapped');
  await page.evaluate(() => {
    const instance = document.querySelector('[data-document-tab][data-active=true] .document-editor').editor;
    instance.view.focus();
    instance.commands.setTextSelection(1);
  });
  await page.keyboard.type('Prefix ');
  const beforeLinkDeletion = await applied();
  await page.evaluate(() => {
    const instance = document.querySelector('[data-document-tab][data-active=true] .document-editor').editor;
    let position;
    instance.state.doc.forEach((node,pos) => { if (node.type.name === 'paragraph' && node.textContent.includes('OpenAI')) position = pos; });
    instance.commands.setNodeSelection(position);
    instance.view.focus();
  });
  await page.keyboard.press('Delete');
  expect(await page.getByTestId('link-url').inputValue()).toBe('https://example.com/mapped');
  await page.keyboard.press('ControlOrMeta+z');
  expect(await applied()).toBe(beforeLinkDeletion);
  await page.getByTestId('link-apply').click();
  expect(await editor.locator('a[href="https://example.com/mapped"]').innerText()).toBe('OpenAI');
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  expect(await applied()).toBe(appliedBeforeDraft);

  // Observe attempted opens without leaving the edited document; one open below uses a real tab.
  const pagesBeforeOpening = page.context().pages().length;
  await page.evaluate(() => {
    window.linkOpens = [];
    const original = window.open.bind(window);
    window.open = (...args) => { window.linkOpens.push(args); return window.realLinkOpen ? original(...args) : null; };
  });
  const opens = () => page.evaluate(() => window.linkOpens);
  const assertOpens = async count => {
    const actual = await opens();
    if (actual.length !== count || actual.some(([, target, features]) => target !== '_blank' || features !== 'noopener')) {
      throw Error(`Unexpected link opens: ${JSON.stringify(actual)}`);
    }
  };
  const existingLink = editor.locator('a[href="https://openai.com"]');
  await existingLink.click();
  await assertOpens(0);
  for (const modifier of ['Control', 'Meta']) {
    // Separate single clicks spatially; ProseMirror classifies nearby rapid clicks as multi-clicks.
    await editor.locator('p.paragraph', {hasText:'A plain paragraph'}).click({position:{x:4,y:4}});
    await existingLink.click({modifiers:[modifier]});
  }
  await assertOpens(2);
  if ((await opens()).some(([url]) => url !== 'https://openai.com/')) throw Error('Wrong clicked link target');
  // ProseMirror excludes drags before handleClick; exercise actual pointer movement.
  const box = await existingLink.boundingBox();
  await page.keyboard.down('Control');
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, {steps:8});
  await page.mouse.up();
  await page.keyboard.up('Control');
  await assertOpens(2);
  // A real IME marks the keys it receives while composing, and prosemirror-view ends a composition
  // at a key that is not. Hold Control before the synthetic composition starts, so the hover and the
  // press carry it without a key.
  await page.keyboard.down('Control');
  await editor.locator('.ProseMirror').dispatchEvent('compositionstart', {data:'한'});
  await existingLink.hover();
  await expect(existingLink).toHaveCSS('cursor', 'text');
  await existingLink.click({modifiers:['Control']});
  await assertOpens(2);
  await editor.locator('.ProseMirror').dispatchEvent('compositionend', {data:'한'});
  await page.keyboard.up('Control');
  // A fragment uses the same click gesture but opens inside this document.
  await editor.locator('a[href="#eq-a"]').click({modifiers:['Control']});
  await expect(editor.getByTestId('link-target-outline')).toBeVisible();
  if (screenshots) {
    await page.setViewportSize({width:1440,height:900});
    await page.mouse.move(0,0);
    await page.screenshot({path:'tmp/in-document-links-1956/jump-1440.png'});
    await page.setViewportSize({width:1280,height:720});
  }
  await assertOpens(2);
  const sourceBeforeOpen = await editor.locator('.ProseMirror').evaluate(el => JSON.stringify(el.editor.getJSON()));
  await select('OpenAI', 'open button');
  await page.keyboard.press("Control+Quote");
  for (const url of ['//example.com', 'mailto:a@example.com', 'javascript:alert(1)', 'https://']) {
    await page.getByTestId('link-url').fill(url);
    if (!await page.getByTestId('link-open').isDisabled() ||
      await page.getByTestId('link-open').locator('..').getAttribute('title') !== 'Enter an http(s) URL or a document link to open it.') throw Error(`Open allowed ${url}`);
  }
  await page.getByTestId('link-url').fill('#missing');
  await expect(page.getByTestId('link-open')).toBeDisabled();
  await expect(page.getByTestId('link-open').locator('..')).toHaveAttribute('title', /Unresolved reference/);
  await page.getByTestId('link-url').fill('#Appendix-Notes');
  await page.getByTestId('link-open').click();
  await expect(editor.getByTestId('link-target-outline')).toBeVisible();
  for (const url of ['http://example.com/path', 'https://example.com/preview']) {
    await page.getByTestId('link-url').fill(url);
    await page.getByTestId('link-url').focus();
    await page.keyboard.press('Tab');
    if (!await page.getByTestId('link-open').evaluate(node => node === document.activeElement)) throw Error('Open is not reachable by Tab');
    await page.keyboard.press('Enter');
    if ((await opens()).at(-1)[0] !== url) throw Error('Open did not use current draft URL');
  }
  await assertOpens(4);
  if (await editor.locator('.ProseMirror').evaluate(el => JSON.stringify(el.editor.getJSON())) !== sourceBeforeOpen) throw Error('Open applied the URL draft');
  // The web surface really opens an isolated tab. Intercept the destination to avoid a network dependency.
  const servePreview = route => route.fulfill({contentType:'text/html',body:'External link preview'});
  await page.context().route('https://example.com/preview', servePreview);
  await page.evaluate(() => { window.realLinkOpen = true; });
  const tabPromise = page.context().waitForEvent('page');
  await page.getByTestId('link-open').click();
  const tab = await tabPromise;
  await tab.waitForLoadState();
  if (tab.url() !== 'https://example.com/preview' || !await tab.evaluate(() => window.opener === null)) throw Error('External tab was not isolated');
  await tab.close();
  await page.context().unroute('https://example.com/preview', servePreview);
  await page.evaluate(() => { window.realLinkOpen = false; });
  await page.getByTestId('link-url').press('Escape');
  const countBeforeNote = (await opens()).length;
  const note = editor.getByTestId('footnote-definition');
  for (const modifiers of [[], ['Control']]) {
    await editor.locator('p.paragraph', {hasText:'A plain paragraph'}).click({position:{x:4,y:4}});
    await page.evaluate(() => {
      window.noteClickPrevented = undefined;
      document.addEventListener('click', event => { window.noteClickPrevented = event.defaultPrevented; }, {once:true});
    });
    await note.getByRole('link', {name:'External note'}).click({modifiers});
    await assertOpens(countBeforeNote);
    expect(await page.evaluate(() => window.noteClickPrevented), `The read-only endnote cancels native link activation (${modifiers})`).toBe(true);
  }
  const pagesAfterNote = page.context().pages();
  if (pagesAfterNote.length !== pagesBeforeOpening) {
    throw Error(`An ignored click opened an unwanted tab: ${JSON.stringify({ before: pagesBeforeOpening, pages: pagesAfterNote.map(tab => tab.url()), scriptOpens: await opens() })}`);
  }
  result.externalOpening = true;

  // Endnote edit sessions can end on outside focus too; the nested reference form must
  // keep its values and Cancel action just like the existing inline-math source form.
  const beforeNoteDraft = await applied();
  await note.getByTestId('endnote-edit').click();
  await select('External note', 'nested reference draft');
  await page.getByTestId('selection-toolbar').getByRole('button',{name:'Cross-reference',exact:true}).click();
  await page.getByTestId('reference-apply').click();
  await note.getByTestId('cross-reference').hover();
  await note.getByTestId('cross-reference-edit').click();
  await editor.locator('p.paragraph', {hasText:'A plain paragraph'}).click({position:{x:4,y:4}});
  expect(await note.getByTestId('reference-form').count(), 'Ending endnote editing retains its reference form').toBe(1);
  expect(await note.getByTestId('reference-apply').isDisabled()).toBe(true);
  await note.getByTestId('endnote-edit').click();
  expect(await note.getByTestId('reference-target').inputValue()).toBe('reference:eq:eq-a');
  expect(await note.getByTestId('reference-apply').isEnabled()).toBe(true);
  await note.getByTestId('reference-cancel').click();
  await page.keyboard.press('ControlOrMeta+z');
  expect(await applied()).toBe(beforeNoteDraft);

  // Retarget an existing link: the form opens with its current URL.
  await select('OpenAI', 'initial retarget');
  for (const event of [
    {key:'ä',code:'Quote',keyCode:222},
    {key:'ù',code:'Quote',keyCode:192},
    {key:"'",code:'Digit4',keyCode:52},
    {key:"'",code:'Backslash',keyCode:220,shiftKey:true},
    ...['Process','Unidentified'].map(key => ({key,code:'Quote',keyCode:52})),
  ]) {
    const allowed = await editor.locator('.ProseMirror').evaluate((node,event) => node.dispatchEvent(new KeyboardEvent('keydown',
      {...event,ctrlKey:true,bubbles:true,cancelable:true})), event);
    if (!allowed || await page.getByTestId('link-form').count()) throw Error('Layout-specific key was intercepted by Link');
  }
  const linkButton = page.getByRole('button', {name:'Link',exact:true});
  if (await linkButton.getAttribute('title') !== "Link (Ctrl+')" ||
      await linkButton.getAttribute('aria-keyshortcuts') !== "Control+' Meta+'") throw Error('Link shortcut label mismatch');
  await page.keyboard.press('Control+Alt+Shift+KeyK');
  if (await page.getByTestId('link-form').count()) throw Error('Previous AltGr-prone shortcut still opens the link form');
  await page.keyboard.press("Control+Quote");
  await page.getByTestId('link-url').waitFor();
  await page.getByTestId('link-url').press('Escape');
  await page.getByTestId('link-form').waitFor({state:'detached'});
  await select('OpenAI', 'Korean code shortcut');
  await editor.locator('.ProseMirror').dispatchEvent('keydown',
    {key:'Process',code:'Quote',keyCode:229,ctrlKey:true,isComposing:true,bubbles:true,cancelable:true});
  if (await page.getByTestId('link-form').count()) throw Error('Link shortcut interrupted composition');
  await editor.locator('.ProseMirror').dispatchEvent('keydown',
    {key:'Unidentified',code:'Quote',keyCode:0,ctrlKey:true,bubbles:true,cancelable:true});
  await page.getByTestId('link-url').waitFor();
  result.physicalKeyLinkShortcut = true;

  result.formPrefilled = await page.getByTestId('link-url').inputValue() === 'https://openai.com';
  // Outside focus and tab switches retain input; only explicit Cancel discards it.
  const appliedBeforeBlur = await editor.locator('.ProseMirror').evaluate(el => JSON.stringify(el.editor.getJSON()));
  for (const destination of ['same document', 'another tab']) {
    await page.getByTestId('link-url').press('Control+a');
    await page.getByTestId('link-url').pressSequentially('https://uncommitted.example');
    if (destination === 'same document') {
      await editor.locator('p.paragraph', {hasText:'A plain paragraph'}).click({position:{x:4,y:4}});
    } else {
      await page.getByRole('tab', {name:'technical-document.md',exact:true}).click();
      await page.getByTestId('link-form').waitFor({state:'detached'});
      await page.locator(`#${linkTab}`).click();
    }
    expect(await page.getByTestId('link-url').inputValue()).toBe('https://uncommitted.example');
    if (await editor.locator('.ProseMirror').evaluate(el => JSON.stringify(el.editor.getJSON())) !== appliedBeforeBlur) throw new Error(`Link blur applied input on ${destination}`);
    await page.getByTestId('link-cancel').click();
    await page.getByTestId('link-form').waitFor({state:'detached'});
    await select('OpenAI', `after blur to ${destination}`);
    await page.getByRole('button', {name:'Link',exact:true}).click();
    if (await page.getByTestId('link-url').inputValue() !== 'https://openai.com') throw new Error(`Cancel retained link input on ${destination}`);
  }
  result.inlineBlurRetainsWithoutApply = true;
  await page.getByTestId('link-url').fill('https://openai.com/research');
  await page.getByTestId('link-apply').click();
  await page.getByTestId('link-form').waitFor({state:'detached'});

  // Relabel: typing inside the link text keeps the link. (Typing at the very start or end of a
  // link, or over all of its text, is outside the link: links are non-inclusive marks.)
  await select('pen', 'relabel existing link');
  await page.keyboard.type('PEN');

  // Remove the link inside bold text; bold stays.
  await select('docs', 'remove bold link');
  await page.getByRole('button', {name:'Link', exact:true}).click();
  // Hold only frames queued by Remove so a slow old focus callback cannot escape coverage.
  // Restore the browser scheduler immediately; release the held work after the next form opens.
  await page.getByTestId('link-remove').evaluate(button => {
    const schedule = window.requestAnimationFrame;
    window.previousLinkFrames = [];
    window.requestAnimationFrame = callback => { window.previousLinkFrames.push(callback); return 0; };
    try { button.click(); } finally { window.requestAnimationFrame = schedule; }
  });
  await page.getByTestId('link-form').waitFor({state:'detached'});

  // Add a link to plain text; the form rejects a URL with spaces first.
  await select('linked', 'add plain-text link');
  await page.keyboard.press("Control+Quote");
  await page.getByTestId('link-url').waitFor();
  await page.evaluate(() => window.previousLinkFrames.forEach(callback => callback(performance.now())));
  await page.getByTestId('link-url').fill('https://example.com/a b');
  await page.getByTestId('link-apply').click();
  result.spacesRejectedInForm = await page.getByText('A URL cannot contain spaces.').filter({visible:true}).count() === 1;
  await page.getByTestId('link-url').fill('https://example.com/linked');
  await page.getByTestId('link-apply').click();
  await page.getByTestId('link-form').waitFor({state:'detached'});

  // Plain text edit in a link paragraph. Click near its start: the floating selection
  // toolbar of the previous selection may cover the paragraph's center.
  await editor.locator('p.paragraph', {hasText: 'for details'}).click({position: {x: 4, y: 4}});
  await page.keyboard.press('End');
  await page.keyboard.type(' Updated.');

  await page.getByRole('button', {name:'Save', exact:true}).click();
  await page.getByText('Saved', {exact:true}).filter({visible:true}).waitFor();
  const saved = await markdown();
  const expected = [
    '---', 'litzio: 1', '---', '',
    '# Links',
    '',
    'See [OPENAI](https://openai.com/research) for **bold docs text** for details. Updated.',
    '',
    'A plain paragraph to [linked](https://example.com/linked) text.',
    '',
    'See {eq}`eq-a` and [details](#eq-a).',
  ].join('\n');
  result.canonicalMarkdown = saved.startsWith(`${expected}\n`);
  result.fragmentLinkStillLink = saved.includes('[details](#eq-a)') && saved.includes('{eq}`eq-a`');

  await open();
  result.linksAfterReload = await editor.locator('a[href="https://openai.com/research"]').innerText() === 'OPENAI' &&
    await editor.locator('a[href="https://example.com/linked"]').innerText() === 'linked' &&
    await editor.locator('a[href="https://a.example/docs"]').count() === 0 &&
    await editor.locator('strong', {hasText: 'bold docs text'}).count() === 1;

  await page.getByTestId('view-read').click();
  const readUrl = page.url();
  const readPages = page.context().pages().length;
  // Read opens an external link in one new tab and keeps the editor's own tab, also with unsaved changes (#3042)
  // and inside an endnote (#3045).
  const bodyUrl = 'https://openai.com/research', noteUrl = 'https://note.example/';
  const serveExternal = route => route.fulfill({contentType:'text/html',body:'External link'});
  for (const url of [bodyUrl, noteUrl]) await page.context().route(url, serveExternal);
  const readLink = editor.locator(`a[href="${bodyUrl}"]`);
  const readNoteLink = note.locator(`a[href="${noteUrl}"]`);
  const unloadPrompts = [];
  page.on('dialog', dialog => { unloadPrompts.push(dialog.type()); void dialog.dismiss(); });
  const opensOnce = async (activate, name, url = bodyUrl) => {
    const opened = page.context().waitForEvent('page');
    await activate();
    const tab = await opened;
    await tab.waitForLoadState();
    expect(tab.url(), name).toBe(url);
    // A second tab from the same gesture would exist by the time the editor answers another frame.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(page.context().pages().length, name).toBe(readPages + 1);
    await tab.close();
    expect(page.url(), name).toBe(readUrl);
    expect(unloadPrompts, name).toEqual([]);
  };
  await opensOnce(() => readLink.click(), 'Read click');
  await opensOnce(() => readLink.press('Enter'), 'Read Enter');
  await opensOnce(() => readNoteLink.click(), 'Read endnote click', noteUrl);
  await opensOnce(() => readNoteLink.press('Enter'), 'Read endnote Enter', noteUrl);
  // A root path must neither replace the document nor open a native tab (#3051).
  const rootLink = note.getByRole('link', {name:'Root path'});
  await rootLink.hover();
  await expect(rootLink).toHaveCSS('cursor', 'text');
  await rootLink.press('Enter');
  await rootLink.click({modifiers:['ControlOrMeta']});
  await rootLink.click();
  expect(page.url()).toBe(readUrl);
  expect(page.context().pages().length).toBe(readPages);
  await page.getByTestId('view-visual').click();
  // The comparison shows blocks near a change: the body link and the endnote each need one.
  for (const text of ['A plain paragraph', 'See the attachment']) {
    await editor.locator('p.paragraph', {hasText:text}).click({position:{x:4,y:4}});
    await page.keyboard.type('Unsaved. ');
  }
  await page.getByTestId('view-read').click();
  await opensOnce(() => readLink.click(), 'Unsaved Read click');
  await opensOnce(() => readLink.press('Enter'), 'Unsaved Read Enter');
  await opensOnce(() => readNoteLink.click(), 'Unsaved Read endnote click', noteUrl);
  await page.getByRole('button', {name:'File actions', exact:true}).click();
  await page.getByRole('menuitem', {name:'Changes before saving', exact:true}).click();
  const comparison = page.getByTestId('save-comparison');
  const comparedLink = comparison.getByRole('link', {name:'OPENAI', exact:true}).first();
  await opensOnce(() => comparedLink.click(), 'Comparison click');
  await opensOnce(() => comparedLink.press('Enter'), 'Comparison Enter');
  // At the edge of the comparison's viewport, the press must not scroll the endnote away from the pointer.
  const comparedNoteLink = comparison.getByRole('link', {name:'External note', exact:true}).first();
  await opensOnce(() => comparedNoteLink.click(), 'Comparison endnote click', noteUrl);
  await opensOnce(() => comparedNoteLink.press('Enter'), 'Comparison endnote Enter', noteUrl);
  // Without a file handler, the native click would prompt to leave the unsaved document (#3048).
  const comparedFile = comparison.getByRole('link', {name:'Nearby file', exact:true}).first();
  await comparedFile.click();
  await comparison.getByRole('link', {name:'Root path'}).first().click();
  await expect(comparison).toBeVisible();
  expect(page.url()).toBe(readUrl);
  expect(unloadPrompts).toEqual([]);
  for (const url of [bodyUrl, noteUrl]) await page.context().unroute(url, serveExternal);
  await page.keyboard.press('Escape');
  await comparison.waitFor({state:'detached'});
  await page.getByTestId('view-visual').click();
  for (let edits = 2; edits > 0; edits--) await editor.locator('.ProseMirror').press('ControlOrMeta+z');
  await expect(editor).not.toContainText('Unsaved. ');
  await page.getByTestId('view-read').click();
  const sectionLink = editor.locator('a[href="#Appendix-Notes"]');
  for (const activate of [() => sectionLink.click(), () => sectionLink.press('Enter')]) {
    await activate();
    await expect(editor.getByTestId('link-target-outline')).toBeVisible();
    expect(page.url()).toBe(readUrl);
    await expect(editor.getByTestId('link-target-outline')).toHaveCount(0);
  }
  await editor.locator('a[href="#missing"]').click({modifiers:['Control']});
  expect(page.url()).toBe(readUrl);
  expect(page.context().pages().length).toBe(readPages);
  await expect(editor.getByTestId('link-target-outline')).toHaveCount(0);
  await expect(page.getByTestId('notice')).toContainText('Unresolved reference');
  await page.getByTestId('view-visual').click();

  const beforePicker = await applied();
  await select('the attachment', 'choose a section');
  await page.keyboard.press('Control+Quote');
  const picker = page.getByRole('button',{name:'Choose document target',exact:true});
  await picker.click();
  const search = page.getByRole('textbox',{name:'Find a target in this document'});
  await expect(search).toBeFocused();
  if (screenshots) {
    await page.mouse.move(0,0);
    for (const [width,height] of [[1920,1080],[1440,900]]) {
      await page.setViewportSize({width,height});
      await page.screenshot({path:`tmp/in-document-links-1956/picker-${width}.png`});
    }
  }
  await search.fill('notes');
  await expect(page.getByRole('menuitem',{name:'Section reference: Appendix Notes'})).toBeVisible();
  await search.press('ArrowDown');
  await expect(page.getByRole('menuitem',{name:'Section reference: Appendix Notes'})).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('link-url')).toHaveValue('#sec-appendix-notes');
  expect(await applied()).toBe(beforePicker);
  await page.getByTestId('link-apply').click();
  await expect(editor.locator('a[href="#sec-appendix-notes"]')).toHaveText('the attachment');
  await expect(editor.getByTestId('label-target').filter({hasText:'sec-appendix-notes'})).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+z');
  expect(await applied()).toBe(beforePicker);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(editor.locator('a[href="#sec-appendix-notes"]')).toHaveText('the attachment');
  const pickerSave = page.waitForResponse(response => response.url().endsWith('/api/document') && response.request().method() === 'POST');
  await page.getByTestId('save').click();
  expect((await pickerSave).ok()).toBe(true);
  expect(await markdown()).toContain('(sec-appendix-notes)=\n\n## Appendix Notes\n\nSee [the attachment](#sec-appendix-notes) for an example.');
  await editor.locator('.ProseMirror').focus();
  await page.keyboard.press('ControlOrMeta+z');
  expect(await applied()).toBe(beforePicker);
  const undoSave = page.waitForResponse(response => response.url().endsWith('/api/document') && response.request().method() === 'POST');
  await page.getByTestId('save').click();
  expect((await undoSave).ok()).toBe(true);
  expect(await markdown()).toBe(saved);

  if (screenshots) {
    const configure = async (language, theme) => {
      await page.getByRole('button',{name:/^(Settings|설정)$/}).click();
      await page.getByTestId('ui-language').selectOption(language);
      await page.getByTestId('theme').selectOption(theme);
      await closeSettingsDialog(page);
      await page.evaluate(() => document.fonts.ready);
    };
    await configure('ko','dark');
    await select('the attachment','Korean dark picker');
    await page.keyboard.press('Control+Quote');
    await page.getByRole('button',{name:'문서 안 대상 고르기'}).click();
    for (const width of [640,1440]) {
      await page.setViewportSize({width,height:900});
      await page.mouse.move(0,0);
      await page.screenshot({path:`tmp/in-document-links-1956/picker-ko-dark-${width}.png`});
    }
    await page.getByTestId('link-cancel').click();
    await configure('en','light');
    await page.setViewportSize({width:1280,height:720});
  }

  // A URL the canonical Markdown cannot keep as typed fails at Save; the file is unchanged.
  await setLink('linked', 'https://example.com/한글');
  await page.getByRole('button', {name:'Save', exact:true}).click();
  await page.getByText('Save failed', {exact:true}).filter({visible:true}).waitFor();
  result.unpreservableRejected = await markdown() === saved;

  result.consoleErrors = problems.filter(message => !message.includes('Failed to load resource'));
  const failed = Object.entries(result).filter(([key, value]) => key !== 'consoleErrors' && value !== true);
  if (failed.length > 0 || result.consoleErrors.length > 0) {
    throw new Error(`Link authoring failed: ${JSON.stringify(result)}\n${saved}`);
  }
  return result;
}
