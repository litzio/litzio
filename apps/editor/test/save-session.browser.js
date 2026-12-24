// Real scratch-file saves across engine history, drafts and an external conflict.
async (page, { expect, openDocument, waitForActivePath, reloadDocument, recoveryRecords, screenshots }) => {
  await page.unrouteAll();
  await page.reload();
  const ready = () => page.locator('[data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
  await ready();
  const origin = page.url().split('/').slice(0, 3).join('/');
  const loaded = await (await page.request.get(`${origin}/api/document`, { headers: { Connection: "close" } })).json();
  const separator = loaded.path.includes('\\') ? '\\' : '/';
  const root = loaded.path.split(separator).slice(0, -4).join(separator);
  const file = [root, 'tmp', 'save-session', 'session.md'].join(separator);
  const technical = [root, 'tmp', 'save-session', 'technical-document.md'].join(separator);
  const result = {};
  const check = (name, value) => { if (!value) throw new Error(name); result[name] = true; };
  const read = async path => (await (await page.request.get(`${origin}/api/document?path=${encodeURIComponent(path)}`, { headers: { Connection: "close" } })).json());
  const save = async () => {
    await page.getByTestId('save').click();
    await page.locator('[data-testid="status"][data-operation^="saved"]').waitFor({state:'attached'});
  };
  const open = async path => {
    await openDocument(page, path);
    await waitForActivePath(page, path);
    await reloadDocument(page);
    await page.locator('[data-slot="dialog-content"]').waitFor({state:'detached'});
    await ready();
  };
  const paragraph = () => page.locator('[data-document-tab][data-active=true] .document-editor > p[data-block="paragraph"]').first();
  const paragraphCaret = atEnd => page.waitForFunction(atEnd => {
    const e = document.querySelector('[data-document-tab][data-active=true] .document-editor').editor;
    const selection = e.state.selection, dom = window.getSelection();
    return e.view.hasFocus() && selection.empty && dom?.isCollapsed && dom.anchorNode &&
      selection.$from.parent === e.state.doc.child(1) &&
      e.view.posAtDOM(dom.anchorNode, dom.anchorOffset) === selection.from &&
      (!atEnd || selection.$from.parentOffset === selection.$from.parent.content.size);
  }, atEnd);
  const undo = async () => { await paragraph().click(); await page.keyboard.press('Control+z'); };
  const redo = async () => { await paragraph().click(); await page.keyboard.press('Control+Shift+z'); };
  await open(file);
  // #1107: native input can leave a hard break at the paragraph end. Save
  // normalizes through Core while retaining the live editing state and history.
  await paragraph().click();
  await paragraphCaret(false);
  await page.keyboard.press('End');
  await paragraphCaret(true);
  await page.keyboard.press('Shift+Enter');
  const withTrailingBreak = await paragraph().innerHTML();
  check('nativeTrailingBreakCreated', withTrailingBreak.includes('<br'));
  await page.getByTestId('save').click();
  await expect(page.getByTestId('status')).toHaveAttribute('data-operation', 'saved');
  check('trailingBreakNotWritten', (await read(file)).source.includes('Alpha.\n\nBeta.') &&
    !(await read(file)).source.includes('Alpha.\\\n'));
  check('trailingBreakRetainedInSession', await paragraph().innerHTML() === withTrailingBreak);
  // #1127: moving off the blank tail lets Save reflect Core cleanup in the live editor.
  // Click the blank tail line itself: the paragraph's vertical center is in the gap between its two
  // lines, where prosemirror-view picks the nearer line from the whole-pixel pointer position.
  const tail = await paragraph().boundingBox();
  await paragraph().click({ position: { x: tail.width / 2, y: tail.height * 3 / 4 } });
  await paragraphCaret(true);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Home');
  await page.waitForFunction(() => document.querySelector('[data-document-tab][data-active=true] .document-editor').editor.state.selection.$from.parentOffset === 0);
  await paragraphCaret(false);
  const beforeCleanup = await page.locator('[data-document-tab][data-active=true] .document-editor').evaluate(element => {
    window.cleanupEditor = element.editor;
    return element.editor.state.selection.toJSON();
  });
  const captureCleanup = async phase => {
    if (!screenshots) return;
    for (const width of [1440, 640]) {
      await page.setViewportSize({width, height:900});
      await page.screenshot({path:`tmp/1127/${phase}-${width}.png`});
    }
    await page.getByRole('button', {name:'Settings', exact:true}).click();
    await page.getByTestId('ui-language').selectOption('ko');
    await page.keyboard.press('Escape');
    await page.getByTestId('settings-dialog').waitFor({state:'detached'});
    await page.evaluate(() => {document.documentElement.dataset.theme = 'dark';});
    await page.screenshot({path:`tmp/1127/${phase}-640-ko-dark.png`});
    await page.getByRole('button', {name:'설정', exact:true}).click();
    await page.getByTestId('ui-language').selectOption('en');
    await page.keyboard.press('Escape');
    await page.getByTestId('settings-dialog').waitFor({state:'detached'});
    await page.evaluate(() => {document.documentElement.dataset.theme = 'light';});
    await page.setViewportSize({width:1440, height:900});
    await page.locator('[data-document-tab][data-active=true] .document-editor').focus();
  };
  await captureCleanup('before');
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('status')).toHaveAttribute('data-operation', 'saved');
  check('trailingBreakRemovedFromScreen', !(await paragraph().innerHTML()).includes('<br'));
  await captureCleanup('after');
  check('cleanupKeepsEditorAndCaret', await page.locator('[data-document-tab][data-active=true] .document-editor').evaluate((element, selection) =>
    element.editor === window.cleanupEditor && JSON.stringify(element.editor.state.selection.toJSON()) === JSON.stringify(selection), beforeCleanup));
  await page.keyboard.press('Control+z');
  check('cleanupUndoRestoresTail', await paragraph().innerHTML() === withTrailingBreak && await page.getByTestId('status').innerText() === 'Unsaved changes');
  await page.keyboard.press('Control+Shift+z');
  check('cleanupRedoIsClean', !(await paragraph().innerHTML()).includes('<br') && await page.getByTestId('status').innerText() !== 'Unsaved changes');
  await save();
  check('cleanupRepeatSaveIsClean', await page.getByTestId('status').innerText() !== 'Unsaved changes');
  await reloadDocument(page);
  await ready();
  check('trailingBreakReopensCanonical', await paragraph().textContent() === 'Alpha.');
  // #1160: real input, mapped caret, separate Undo and canonical reopening.
  await paragraph().click();
  await page.keyboard.press('Home');
  await page.keyboard.type('   ');
  await page.keyboard.press('End');
  await paragraphCaret(true);
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('status')).toHaveAttribute('data-operation', 'saved');
  check('leadingSpacesRemovedFromScreenAndFile', await paragraph().textContent() === 'Alpha.' &&
    !(await read(file)).source.includes('&#x20;'));
  check('leadingCleanupMapsCaret', await paragraph().evaluate(element => {
    const editor = element.closest('.document-editor').editor;
    return editor.state.selection.$from.parentOffset === 6;
  }));
  await page.keyboard.press('Control+z');
  check('leadingCleanupUndo', await paragraph().textContent() === '   Alpha.' &&
    await page.getByTestId('status').innerText() === 'Unsaved changes');
  await page.keyboard.press('Control+Shift+z');
  check('leadingCleanupRedo', await paragraph().textContent() === 'Alpha.' &&
    await page.getByTestId('status').innerText() !== 'Unsaved changes');
  await reloadDocument(page);
  await ready();
  check('leadingCleanupReopensCanonical', await paragraph().textContent() === 'Alpha.');
  await paragraph().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Saved');
  await page.evaluate(() => {
    const editor = document.querySelector('[data-document-tab][data-active=true] .document-editor').editor;
    window.saveSession = {editor, selection: editor.state.selection.toJSON(), browserSave: []};
    window.addEventListener('keydown', event => { if (event.code === 'KeyS') window.saveSession.browserSave.push(!event.defaultPrevented); });
  });
  // Ctrl+S from the editor saves through the Save path without leaving the editor.
  await page.keyboard.press('Control+s');
  await page.locator('[data-testid="status"][data-operation^="saved"]').waitFor({state:'attached'});
  check('saveShortcutKeepsEditorFocusSelectionAndHistory', await page.evaluate(() => {
    const e = document.querySelector('[data-document-tab][data-active=true] .document-editor').editor;
    return e === window.saveSession.editor && JSON.stringify(e.state.selection.toJSON()) === JSON.stringify(window.saveSession.selection) &&
      e.can().undo() && e.view.hasFocus() && JSON.stringify(window.saveSession.browserSave) === '[false]';
  }));
  check('firstFile', (await read(file)).source.includes('Alpha. Saved'));
  await undo();
  check('undoAfterSaveDirty', await page.getByTestId('status').innerText() === 'Unsaved changes');
  await save();
  check('undoSaved', (await read(file)).source.includes('Alpha.\n'));
  await redo();
  await save();
  check('redoSaved', (await read(file)).source.includes('Alpha. Saved'));

  // Enter leaves an empty editing paragraph in place. It does not block a Save or become a file block.
  await paragraph().click();
  await page.keyboard.press('End');
  // Native End collapses even a multi-click selection; wait for the engine and DOM
  // to agree on that caret before Enter can replace the still-selected paragraph.
  await paragraphCaret(true);
  await page.keyboard.press('Enter');
  const selection = await page.evaluate(() => document.querySelector('[data-document-tab][data-active=true] .document-editor').editor.state.selection.from);
  await save();
  check('emptyParagraphRetained', await page.locator('[data-document-tab][data-active=true] .document-editor > p[data-block="paragraph"]').count() === 3 &&
    await page.evaluate(pos => document.querySelector('[data-document-tab][data-active=true] .document-editor').editor.state.selection.from === pos, selection));
  const emptyParagraphSaved = await read(file);
  await expect(emptyParagraphSaved.document.blocks, `emptyParagraphNotWritten: ${JSON.stringify(emptyParagraphSaved)}`).toHaveLength(3);
  result.emptyParagraphNotWritten = true;
  await page.locator('[data-document-tab][data-active=true] .document-editor').focus();
  await page.keyboard.type('Inserted.');
  await save();
  check('typingAfterEmptySave', (await read(file)).source.includes('Inserted.'));
  await undo();
  await save();
  check('undoInsertionAcrossSave', !(await read(file)).source.includes('Inserted.'));
  await redo();
  await save();

  // Deletion and history still address the opening snapshot after indexes have changed.
  await page.getByText('Beta.', {exact:true}).filter({visible:true}).hover();
  await page.getByRole('button', {name:'Move paragraph block 4', exact:true}).click();
  await page.getByRole('menuitem', {name:'Delete', exact:true}).click();
  await save();
  check('deletionSaved', !(await read(file)).source.includes('Beta.'));
  await undo();
  await save();
  check('undoDeletionSaved', (await read(file)).source.includes('Beta.'));

  // Set a precise text selection to isolate split/save history from pointer hit testing.
  await page.locator('[data-document-tab][data-active=true] .document-editor').evaluate(element => {
    const e = element.editor;
    e.commands.setTextSelection(e.state.doc.firstChild.nodeSize + 3);
    e.view.focus();
  });
  await page.keyboard.press('Enter');
  await save();
  check('splitSaved', (await read(file)).source.includes('Al\n\npha. Saved'));
  await undo(); await save();
  check('undoSplitSaved', (await read(file)).source.includes('Alpha. Saved'));
  await redo(); await save();
  await page.getByText('pha. Saved', {exact:true}).filter({visible:true}).click(); await page.keyboard.press('Home'); await page.keyboard.press('Backspace');
  await save();
  check('mergeAfterSavedSplit', (await read(file)).source.includes('Alpha. Saved'));

  // Keep the real write response in flight while another structural edit is typed.
  let release, arrived;
  const gate = new Promise(resolve => { release = resolve; });
  const received = new Promise(resolve => { arrived = resolve; });
  await page.route('**/api/document', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    const response = await route.fetch({ headers: { ...route.request().headers(), Connection: "close" } }); arrived(); await gate; await route.fulfill({response});
  });
  await page.getByTestId('save').click(); await received;
  await paragraph().click();
  // Click completes before Chrome's selectionchange necessarily reaches ProseMirror.
  await paragraphCaret(false);
  await page.keyboard.press('End');
  await paragraphCaret(true);
  await page.keyboard.press('Enter');
  await page.keyboard.type('DuringSave');
  const pendingParagraphs = await page.locator('[data-document-tab][data-active=true] .document-editor > p[data-block="paragraph"]').allTextContents();
  check('pendingEditFollowsParagraph', pendingParagraphs[0] === 'Alpha. Saved' && pendingParagraphs[1] === 'DuringSave');
  const pendingDocument = await page.locator('[data-document-tab][data-active=true] .document-editor').evaluate(element => JSON.stringify(element.editor.getJSON()));
  release();
  await page.locator('[data-testid="status"][data-operation="saved-pending"]').waitFor({state:'attached'});
  check('pendingStructureRetained', pendingDocument.includes('DuringSave') &&
    await page.locator('[data-document-tab][data-active=true] .document-editor').evaluate(element => JSON.stringify(element.editor.getJSON())) === pendingDocument &&
    !(await read(file)).source.includes('DuringSave'));
  await page.unrouteAll(); await save();
  check('pendingStructureSavedNext', (await read(file)).source.includes('DuringSave'));

  // Exercise the real Host's split-part refusal, independently of the earlier click timing.
  // A single emptied opening paragraph is rejected locally (covered by editor.test.ts).
  await page.locator('[data-document-tab][data-active=true] .document-editor').evaluate(element => {
    const e = element.editor;
    e.commands.setTextSelection(e.state.doc.firstChild.nodeSize + 3);
    e.view.focus();
  });
  await page.keyboard.press('Enter');
  await save();
  const beforeInvalid = (await read(file)).source;
  await page.locator('[data-document-tab][data-active=true] .document-editor').evaluate(element => {
    const e = element.editor, from = e.state.doc.firstChild.nodeSize + 1;
    e.commands.setTextSelection({from, to:from + e.state.doc.child(1).content.size}); e.view.focus();
  });
  await page.keyboard.press('Backspace');
  await page.getByRole('button', {name:'Close session.md',exact:true}).click();
  const rejectedSave = page.waitForResponse(response => response.url() === `${origin}/api/document` && response.request().method() === 'POST');
  await page.getByRole('dialog', {name:'Save changes to “session.md”?',exact:true}).getByRole('button', {name:'Save',exact:true}).click();
  const rejected = await rejectedSave;
  check('invalidContentRejectedByHost', rejected.status() === 400 && await rejected.finished() === null);
  await page.getByText('Save failed', {exact:true}).filter({visible:true}).waitFor();
  await page.locator('[data-slot="dialog-content"]').waitFor({state:'detached'});
  check('invalidContentStopsClose', await page.getByTestId('current-file').getAttribute('title') === file && await page.getByTestId('new-file-name').count() === 0);
  await page.getByTestId('error').getByText('Technical details', {exact:true}).click();
  const invalid = { error: await page.getByTestId('error').innerText(), diskKept: (await read(file)).source === beforeInvalid,
    paragraph: await paragraph().textContent() };
  if (!invalid.error.includes('Block 2 (paragraph)') || !invalid.error.includes('empty paragraph') || !invalid.error.includes('Enter text') || !invalid.diskKept || invalid.paragraph !== '') throw new Error(JSON.stringify(invalid));
  check('invalidContentLocatedAndRetained', true);
  await undo(); await save();

  // A rejected save must not acknowledge the edited state or break subsequent history/save.
  await paragraph().click(); await page.keyboard.press('End'); await page.keyboard.type(' Retry');
  await page.route('**/api/document', route => route.request().method() === 'POST'
    ? route.fulfill({status:400, json:{error:'Temporary save failure'}}) : route.continue());
  // The shortcut reports a failure exactly like the button.
  await page.keyboard.press('Control+s');
  await page.getByText('Save failed', {exact:true}).filter({visible:true}).waitFor();
  await page.getByTestId('error').getByText('Technical details', {exact:true}).click();
  check('shortcutFailureShown', (await page.getByTestId('error').innerText()).includes('Temporary save failure'));
  check('failureRetainsInput', (await paragraph().innerText()).includes('Retry') && !(await read(file)).source.includes('Retry'));
  // A malformed response cannot acknowledge Save or promise that the disk was not written.
  await page.unrouteAll();
  await page.route('**/api/document', route => route.request().method() === 'POST'
    ? route.fulfill({status:200, contentType:'text/plain', body:'Not a JSON acknowledgement'}) : route.continue());
  await page.keyboard.press('Control+s');
  await page.getByText('Save failed', {exact:true}).filter({visible:true}).waitFor();
  await page.getByTestId('error').getByText('Technical details', {exact:true}).click();
  const unconfirmed = await page.getByTestId('error').innerText();
  check('unconfirmedSaveExplained', unconfirmed.includes('Save result unconfirmed') && unconfirmed.includes('may already have been saved') && unconfirmed.includes('Keep your edits'));
  check('unconfirmedRetainsInput', (await paragraph().innerText()).includes('Retry') && !(await read(file)).source.includes('Retry'));
  await page.unrouteAll(); await save();
  check('retryWrites', (await read(file)).source.includes('Retry'));

  // Real independent write to the same file; local save must conflict and Source must remain recoverable.
  await paragraph().click(); await page.keyboard.press('End'); await page.keyboard.type(' Local');
  const external = await read(file);
  const target = external.document.blocks.find(block => block.block === 'paragraph');
  const response = await page.request.post(`${origin}/api/document`, { headers: { Origin: origin, Connection: "close" },data:{path:file, revision:external.revision, base:{source:external.source},
    paragraphs:[{path:target.path, content:[{kind:'text', text:'External.'}]}]}});
  check('externalWrite', response.ok());
  await page.getByTestId('save').click(); await page.getByText('Save conflict', {exact:true}).filter({visible:true}).waitFor();
  check('conflictPreservesBoth', (await paragraph().innerText()).includes('Local') && (await read(file)).source.includes('External.'));
  await page.getByTestId('view-source').click(); await page.locator('[data-document-tab][data-active=true]').getByTestId('source-view').waitFor();
  check('conflictSourceRecovery', (await page.locator('[data-document-tab][data-active=true]').getByTestId('source-view').innerText()).includes('Local'));
  await page.getByTestId('view-visual').click();
  await page.getByRole('button', {name:'File actions', exact:true}).click();
  await page.getByRole('menuitem', {name:'Reload', exact:true}).click();
  await page.getByRole('dialog', {name:'Discard local changes?'}).waitFor();
  const keepEditing = page.getByRole('button', {name:'Keep editing', exact:true});
  const discard = page.getByRole('button', {name:'Discard and reload', exact:true});
  // Base UI applies initial focus on an animation frame after the dialog becomes visible.
  await keepEditing.and(page.locator(':focus')).waitFor({state:'visible', timeout:5000});
  check('reloadDefaultsToKeepEditing', await keepEditing.evaluate(element => element === document.activeElement));
  // Measure rendered colors, not utility classes; all button faces are opaque.
  const discardAppearance = () => discard.evaluate(element => {
    const style = getComputedStyle(element), canvas = document.createElement('canvas'), context = canvas.getContext('2d');
    const rgb = color => {
      context.clearRect(0, 0, 1, 1); context.fillStyle = color; context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data];
    };
    const luminance = color => rgb(color).slice(0, 3).map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; })
      .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
    const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
    const danger = style.getPropertyValue('--id-color-danger');
    // The outer ring is drawn on the surface around the button: composite its color there.
    const over = (top, bottom) => { const a = top[3] / 255; return top.slice(0, 3).map((v, i) => v * a + bottom[i] * (1 - a)).concat(255); };
    const layers = []; for (let e = element.parentElement; e; e = e.parentElement) { const b = rgb(getComputedStyle(e).backgroundColor); if (b[3]) layers.push(b); if (b[3] === 255) break; }
    const outer = layers.reverse().reduce((acc, b) => over(b, acc), [255, 255, 255, 255]);
    const asCss = v => `rgb(${v[0]}, ${v[1]}, ${v[2]})`;
    const ringColor = [...style.boxShadow.matchAll(/(rgba?\([^)]+\)) 0px 0px 0px ([\d.]+)px(?! inset)/g)]
      .filter(([, color, spread]) => Number(spread) >= 2 && rgb(color)[3] > 0).map(([, color]) => color)[0];
    const ring = ringColor ? asCss(over(rgb(ringColor), outer)) : undefined;
    return { danger: JSON.stringify(rgb(style.color)) === JSON.stringify(rgb(danger)), background: style.backgroundColor,
      textContrast: contrast(style.color, style.backgroundColor), boundaryContrast: contrast(style.borderColor, style.backgroundColor),
      focusVisible: element.matches(':focus-visible'), ringContrast: ring ? Math.min(contrast(ring, asCss(outer)), contrast(ring, style.backgroundColor)) : 0, focused: element === document.activeElement,
      opaque: style.opacity === '1' && rgb(style.backgroundColor)[3] === 255 };
  });
  result.themeContrasts = [];
  for (const theme of ['light','dark']) {
  await page.evaluate(theme => {document.documentElement.dataset.theme = theme;}, theme);
  await keepEditing.focus(); await page.mouse.move(0,0);
  const restAppearance = await discardAppearance();
  check('reloadDiscardUsesDangerAndReadableText', restAppearance.opaque && restAppearance.danger && restAppearance.textContrast >= 4.5 && restAppearance.boundaryContrast >= 3);
  await discard.hover();
  const hoverAppearance = await discardAppearance();
  check('reloadDiscardHoverStaysDangerAndReadable', hoverAppearance.opaque && hoverAppearance.danger && hoverAppearance.background !== restAppearance.background &&
    hoverAppearance.textContrast >= 4.5 && hoverAppearance.boundaryContrast >= 3);
  await page.mouse.move(0, 0);
  await keepEditing.press('Tab');
  const focusAppearance = await discardAppearance();
  check('reloadDiscardKeyboardFocusIsVisibleAndReadable', focusAppearance.opaque && focusAppearance.focusVisible && focusAppearance.focused &&
    focusAppearance.ringContrast >= 3 && focusAppearance.danger && focusAppearance.textContrast >= 4.5);
  result.themeContrasts.push({theme,restAppearance,hoverAppearance,focusAppearance});
  }
  await page.getByRole('button', {name:'Keep editing', exact:true}).click();
  check('reloadCancelKeepsWork', (await paragraph().innerText()).includes('Local'));
  check('beforeUnloadProtected', await page.evaluate(() => {
    const event = new Event('beforeunload', {cancelable:true}); window.dispatchEvent(event); return event.defaultPrevented;
  }));
  await page.getByRole('button', {name:'File actions', exact:true}).click();
  await page.getByRole('menuitem', {name:'Reload', exact:true}).click();
  let releaseReload, reloadArrived;
  const reloadGate = new Promise(resolve => { releaseReload = resolve; });
  const reloadReceived = new Promise(resolve => { reloadArrived = resolve; });
  const holdReload = async route => {
    if (route.request().method() !== 'GET') return route.continue();
    reloadArrived(); await reloadGate; await route.continue();
  };
  await page.route('**/api/document**', holdReload);
  try {
    await discard.click(); await reloadReceived;
    for (const theme of ['light','dark']) {
    await page.evaluate(theme => {document.documentElement.dataset.theme = theme;}, theme);
    const disabledAppearance = await discardAppearance();
    check('reloadDiscardDisabledRemainsReadable', await discard.isDisabled() && disabledAppearance.opaque && disabledAppearance.textContrast >= 4.5);
    }
    await page.evaluate(() => {document.documentElement.dataset.theme = 'light';});
    releaseReload(); await ready();
  } finally {
    releaseReload(); await page.unroute('**/api/document**', holdReload);
  }
  check('reloadUsesDisk', (await paragraph().innerText()) === 'External.');

  const blockCount = (await read(file)).document.blocks.length;
  await page.locator('[data-slot="dialog-content"]').waitFor({state:'detached'});
  await page.locator('[data-document-tab][data-active=true] .document-editor').evaluate(element => {
    const e = element.editor; e.commands.setTextSelection(e.state.doc.firstChild.nodeSize + 1); e.view.focus();
  });
  await page.keyboard.press('Enter');
  await save();
  const leading = { blocks:(await read(file)).document.blocks.length, blockCount, text:await paragraph().textContent(),
    json:await page.locator('[data-document-tab][data-active=true] .document-editor').evaluate(element => element.editor.getJSON()) };
  if (leading.blocks !== blockCount || leading.text !== '') throw new Error(JSON.stringify(leading));
  check('leadingEmptyParagraphNotWritten', true);
  await undo(); await save();

  // Existing drafts survive saving applied body content and Source switching, then Apply saves them.
  await open(technical);
  const body = page.getByText('The current reference is calculated from the active power command.', {exact:true}).filter({visible:true});
  await body.click(); await page.keyboard.press('End'); await page.keyboard.type(' BodySaved');
  const equation = page.locator('[data-document-tab][data-active=true] [data-block="equation"]').first();
  await equation.hover(); await equation.getByRole('button', {name:'Equation properties', exact:true}).click();
  await page.locator('[data-block="equation"][data-editing="true"]').getByTestId('equation-edit-source').click();
  await page.getByTestId('equation-latex').fill('x + 40');
  await save();
  check('draftSaveIsExplicit', (await page.getByTestId('status').innerText()) === 'Unsaved changes' && await page.getByTestId('draft-indicator').isVisible());
  check('onlyAppliedContentWritten', (await read(technical)).source.includes('BodySaved') && !(await read(technical)).source.includes('x + 40'));
  await page.getByTestId('view-source').click(); await page.locator('[data-document-tab][data-active=true]').getByTestId('source-view').waitFor();
  check('sourceExcludesDraft', !(await page.locator('[data-document-tab][data-active=true]').getByTestId('source-view').innerText()).includes('x + 40'));
  await page.getByTestId('view-visual').click();
  check('draftRetained', await page.getByTestId('equation-latex').inputValue() === 'x + 40');
  await page.getByTestId('equation-apply').click(); await save();
  check('appliedDraftWritten', (await read(technical)).source.includes('x + 40'));
  await page.getByRole('button', {name:'File actions', exact:true}).click();
  await page.getByRole('menuitem', {name:'Reload', exact:true}).click(); await ready();
  check('reopenedAppliedEquation', await page.locator('[data-document-tab][data-active=true] [data-block="equation"] .katex').count() > 0 &&
    (await page.locator('[data-document-tab][data-active=true]').getByTestId('document-editor').innerText()).includes('BodySaved'));

  // Keep the scattered opening source through normalization, Figure/history changes and a
  // delayed acknowledgement. The existing footnote fixture has only valid references/definitions.
  const notes = [root, 'tmp', 'footnotes', 'sections.md'].join(separator);
  const opening = await read(notes);
  const canonical = '---\nlitzio: 1\n---\n\n# Document\n\n## Section A\n\nFirst claim[^b] and another[^a].\n\n## Section B\n\n' +
    'Another paragraph[^b].\n\n[^b]: First note.\n\n[^a]: Second note.\n';
  await open(notes);
  check('endnoteOpenKeepsSourceAndRevision', (await read(notes)).source === opening.source &&
    (await read(notes)).revision === opening.revision && await page.getByTestId('status').innerText() !== 'Unsaved changes');
  await page.locator('[data-document-tab][data-active=true] .document-editor').evaluate(element => { window.endnoteReplayEditor = element.editor; });
  const editor = page.locator('[data-document-tab][data-active=true] .document-editor');
  const same = (name, actual, expected) => {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${name}: ${JSON.stringify({actual, expected})}`);
  };
  const state = () => editor.evaluate(element => ({
    document: element.editor.getJSON(), selection: element.editor.state.selection.toJSON(),
    sameEditor: element.editor === window.endnoteReplayEditor,
  }));
  const preview = async expected => {
    const before = await read(notes);
    await page.getByTestId('view-source').click();
    const source = page.locator('[data-document-tab][data-active=true]').getByTestId('source-view').locator('pre');
    await source.waitFor();
    same('Endnote replay Source', await source.textContent(), expected);
    await page.getByTestId('view-visual').click();
    await editor.waitFor();
    const after = await read(notes);
    same('Source must not write', [after.source, after.revision], [before.source, before.revision]);
  };
  const saves = [];
  let acknowledged = opening, savedEdits, hold, releaseReplay;
  const replayRoute = async route => {
    if (route.request().method() !== 'POST') return route.continue();
    const request = route.request().postDataJSON();
    const response = await route.fetch({ headers: { ...route.request().headers(), Connection: "close" } });
    saves.push({request, status: response.status(), response: await response.json()});
    if (hold) { hold.arrived(); await hold.gate; }
    await route.fulfill({response});
  };
  await page.route('**/api/document', replayRoute);
  const verifySave = async (expected, expectedState, name) => {
    const disk = await read(notes), saved = saves.at(-1);
    same(`${name} Markdown`, disk.source, expected);
    same(`${name} status`, saved.status, 200);
    same(`${name} request revision`, saved.request.revision, acknowledged.revision);
    same(`${name} opening source`, saved.request.base.source, opening.source);
    same(`${name} savedEdits`, saved.request.base.savedEdits, savedEdits);
    const digest = await page.evaluate(async source => [...new Uint8Array(await crypto.subtle.digest('SHA-256',
      new TextEncoder().encode(source)))].map(byte => byte.toString(16).padStart(2, '0')).join(''), disk.source);
    same(`${name} revision`, [disk.revision, saved.response.revision], [digest, digest]);
    same(`${name} Editor/selection`, await state(), expectedState);
    check(`${name} retains Editor`, expectedState.sameEditor);
    const {path, revision, base, ...edits} = saved.request;
    savedEdits = edits;
    acknowledged = disk;
  };
  const saveState = async (expected, name) => {
    await preview(expected);
    const submittedState = await state();
    await save();
    await verifySave(expected, submittedState, name);
    await preview(expected);
  };
  try {
    await saveState(canonical, 'endnoteNormalization');
    check('normalizationChangedRevision', acknowledged.revision !== opening.revision && opening.source !== canonical);
    await paragraph().click(); await page.keyboard.press('End'); await page.keyboard.type(' Edited.');
    const edited = canonical.replace('another[^a].', 'another[^a]. Edited.');
    await saveState(edited, 'bodyAfterNormalization');
    await undo(); await saveState(canonical, 'undoNormalizedBody');
    await redo(); await saveState(edited, 'redoNormalizedBody');

    await paragraph().hover();
    await page.getByRole('button', {name:/Insert block after paragraph block/}).first().click();
    await page.getByRole('menuitem', {name:'Figure', exact:true}).click();
    const empty = edited.replace('Edited.\n\n## Section B', 'Edited.\n\n:::{figure}\n:::\n\n## Section B');
    await saveState(empty, 'emptyFigureWithEndnotes');
    await undo(); await saveState(edited, 'undoFigureWithEndnotes');
    await redo(); await saveState(empty, 'redoFigureWithEndnotes');

    // Move the first b reference to its paragraph end in one transaction; the endnote plugin
    // follows it in the same history event. The Figure and every opening locator remain.
    await editor.evaluate(element => {
      const {state, view} = element.editor;
      let block, start;
      state.doc.forEach((node, pos) => { if (node.type.name === 'paragraph' && node.textContent.startsWith('First claim')) { block = node; start = pos + 1; } });
      let at;
      block.forEach((node, offset) => { if (node.type.name === 'footnoteReference' && node.attrs.label === 'b') at = start + offset; });
      const chip = state.doc.nodeAt(at);
      view.dispatch(state.tr.insert(start + block.content.size, chip).delete(at, at + chip.nodeSize));
    });
    const reordered = empty.replace('First claim[^b] and another[^a]. Edited.', 'First claim and another[^a]. Edited.[^b]')
      .replace('[^b]: First note.\n\n[^a]: Second note.\n', '[^a]: Second note.\n\n[^b]: First note.\n');
    await saveState(reordered, 'reorderedEndnotesWithFigure');
    await undo(); await saveState(empty, 'undoEndnoteOrderWithFigure');
    await redo(); await saveState(reordered, 'redoEndnoteOrderWithFigure');

    const figure = editor.locator('[data-block="figure"]');
    const editCaption = async caption => {
      await figure.getByTestId('figure-caption-content').evaluate(element => {
        const editor = element.closest('.document-editor').editor;
        const path = element.closest('[data-block="figure"]').getAttribute('data-source-path');
        editor.state.doc.forEach((node, pos) => {
          if (node.type.name === 'figure' && node.attrs.sourcePath === path)
            editor.commands.setTextSelection({from:pos + 1,to:pos + node.nodeSize - 1});
        });
        editor.view.focus();
        if (!editor.view.hasFocus()) throw Error("Caption input requires editor focus");
      });
      if (caption) await page.keyboard.type(caption);
      else await page.keyboard.press('Backspace');
    };
    await editCaption('Reserved.');
    const captioned = reordered.replace(':::{figure}\n:::', ':::{figure}\n\nReserved.\n:::');
    await preview(captioned);

    // Fetch commits the actual file; only its response is held. No clock delay or mocked revision.
    let arrived;
    const received = new Promise(resolve => { arrived = resolve; });
    const gate = new Promise(resolve => { releaseReplay = resolve; });
    hold = {arrived, gate};
    await page.getByTestId('save').click(); await received;
    same('Held Save writes only its snapshot', (await read(notes)).source, captioned);
    await editor.locator('[data-block="footnote"][data-label="b"]').getByTestId('endnote-edit').click();
    // Wait for the explicitly opened definition's caret before typing during Save.
    await page.waitForFunction(() => {
      const selection = document.querySelector('[data-document-tab][data-active=true] .document-editor').editor.state.selection;
      return selection.empty && selection.$from.parent.type.name === 'footnoteDefinition' && selection.$from.parent.attrs.label === 'b';
    });
    await page.keyboard.press('End'); await page.keyboard.type(' During save.');
    const pendingState = await state();
    releaseReplay();
    await page.locator('[data-testid="status"][data-operation="saved-pending"]').waitFor({state:'attached'});
    hold = undefined;
    await verifySave(captioned, pendingState, 'captionSaveWithPendingEndnote');
    check('pendingEndnoteStaysDirty', await page.getByTestId('status').innerText() === 'Unsaved changes');
    const latest = captioned.replace('[^b]: First note.', '[^b]: First note. During save.');
    await preview(latest);
    await saveState(latest, 'pendingEndnoteNextSave');
    await undo(); await saveState(captioned, 'undoPendingEndnote');
    await redo(); await saveState(latest, 'redoPendingEndnote');
    await editCaption('');
    const latestEmpty = latest.replace(':::{figure}\n\nReserved.\n:::', ':::{figure}\n:::');
    await saveState(latestEmpty, 'restoreEmptyFigureKeepsPendingEndnote');

    await page.getByRole('button', {name:'File actions', exact:true}).click();
    await page.getByRole('menuitem', {name:'Reload', exact:true}).click(); await ready();
    const reloaded = await read(notes);
    same('Reload keeps Markdown and revision', [reloaded.source, reloaded.revision], [latestEmpty, acknowledged.revision]);
    same('Empty Figure survives Reload', reloaded.document.blocks.filter(block => block.block === 'figure')
      .map(block => [block.contentKind, block.label, block.caption.text]), [['none', '', '']]);
    same('Endnotes survive Reload in reference order', reloaded.document.blocks.filter(block => block.block === 'footnote')
      .map(block => [block.label, block.text]), [['a', 'Second note.'], ['b', 'First note. During save.']]);
    check('emptyFigureAndEndnotesVisibleAfterReload', await editor.locator('[data-block="figure"]').count() === 1 &&
      JSON.stringify(await editor.locator('[data-block="footnote"]').evaluateAll(nodes => nodes.map(node => node.dataset.label))) === '["a","b"]');
    await preview(latestEmpty);
  } finally {
    releaseReplay?.();
    await page.unroute('**/api/document', replayRoute);
  }
  // Valid Unicode remains literal across consecutive writes and a real Reload.
  await open(file);
  await paragraph().click(); await page.keyboard.press('End');
  await page.keyboard.insertText(' 한글 😀 �');
  await save();
  check('unicodeWritten', (await read(file)).source.includes('한글 😀 �'));
  await page.keyboard.insertText(' Again.');
  await save();
  const unicodeSaved = await read(file);
  await page.getByRole('button', {name:'File actions', exact:true}).click();
  await page.getByRole('menuitem', {name:'Reload', exact:true}).click(); await ready();
  const unicodeReloaded = await read(file);
  check('unicodeRepeatSaveReload', unicodeReloaded.source.includes('한글 😀 � Again.') &&
    unicodeReloaded.source === unicodeSaved.source && unicodeReloaded.revision === unicodeSaved.revision &&
    (await paragraph().innerText()).includes('한글 😀 � Again.'));
  // Native Chromium composition protocol exercises IME replacement ranges; DOM
  // composition events alone cannot reproduce a composing text node being replaced.
  const beforeComposition = await paragraph().textContent();
  await paragraph().click();
  await page.keyboard.press('Home');
  await page.keyboard.type('   ');
  await page.keyboard.press('End');
  await paragraphCaret(true);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.imeSetComposition', {text:'한', selectionStart:1, selectionEnd:1});
    await page.waitForFunction(() => document.querySelector('[data-document-tab][data-active=true] .document-editor').editor.view.composing);
    await page.keyboard.press('Control+s');
    await expect(page.getByTestId('status')).toHaveAttribute('data-operation', 'saved');
    const composingScreen = await paragraph().textContent();
    await cdp.send('Input.imeSetComposition', {text:'한글', selectionStart:2, selectionEnd:2});
    await cdp.send('Input.insertText', {text:'한글'});
    await page.waitForFunction(() => !document.querySelector('[data-document-tab][data-active=true] .document-editor').editor.view.composing);
    await expect(paragraph()).toHaveText('   ' + beforeComposition + '한글');
    check('compositionSaveDefersCleanup', composingScreen === '   ' + beforeComposition + '한');
    await save();
    check('compositionConfirmedSavedExactly', await paragraph().textContent() === beforeComposition + '한글' &&
      (await read(file)).source.includes(beforeComposition + '한글') && !(await read(file)).source.includes('&#x20;'));
    await reloadDocument(page);
    await ready();
    check('compositionSaveReloadHasNoDuplicate', await paragraph().textContent() === beforeComposition + '한글');
  } finally {
    await cdp.detach();
  }
  // A late correction is an external revision for a dirty tab. It must not replace
  // input entered after the acknowledgement. Worker mismatch injection lives in the HTTP test.
  const savedAt = path => page.evaluate(path => JSON.parse(localStorage.getItem("litzio.recentDocuments.v1") ?? "[]")
    .find(entry => entry.path === path)?.savedAt, path);
  const savedSection = path => page.evaluate(path => JSON.parse(localStorage.getItem("litzio.recentDocuments.v1") ?? "[]")
    .find(entry => entry.path === path)?.section, path);
  const localFile = [root, 'tmp', 'save-session', 'local-write.md'].join(separator);
  await open(localFile);
  let correctionRevision;
  await page.route('**/api/local-write-status?*', route => route.fulfill({json: correctionRevision
    ? {state:'corrected', revision:correctionRevision} : {state:'pending'}}));
  try {
    await paragraph().click(); await page.keyboard.press('End'); await page.keyboard.type(' Fast.');
    const posted = page.waitForResponse(response => response.url() === origin + '/api/document' && response.request().method() === 'POST');
    await save();
    const provisional = await (await posted).json();
    expect(provisional.pendingLocalWrite).toBe(true);
    expect(await savedAt(localFile)).toBeNull();
    await paragraph().click(); await page.keyboard.press('End'); await page.keyboard.type(' Keep this edit.');
    const source = (await read(localFile)).source;
    const corrected = await page.request.post(origin + '/api/document', {headers: {Origin:origin, Connection:'close'},
      data: {path:localFile, revision:provisional.revision, base:{source},
        paragraphs:[{path:[1], content:[{kind:'text', text:'First paragraph. Corrected.'}]}]}});
    expect(corrected.ok()).toBe(true);
    correctionRevision = (await corrected.json()).revision;
    await expect(page.getByTestId('local-write-correction')).toContainText('The Host checked your save and corrected the file.');
    await expect(page.getByTestId('external-change')).toBeVisible();
    await expect.poll(() => savedAt(localFile)).toBeGreaterThan(0);
    await expect(paragraph()).toHaveText('First paragraph. Fast. Keep this edit.');
    check('dirtyTabKeepsInputAfterLocalSaveCorrection', (await read(localFile)).revision === correctionRevision);
  } finally { await page.unroute('**/api/local-write-status?*'); }

  for (const closeBeforeReceipt of [false, true]) {
    const name = closeBeforeReceipt ? 'local-write-closed.md' : 'local-write-rejected.md';
    const path = [root, 'tmp', 'save-session', name].join(separator);
    await open(path);
    const original = await read(path);
    let holdReceipt = true;
    const receiptURL = '**/api/local-write-status?*';
    const saveResponse = () => page.waitForResponse(response => response.url() === origin + '/api/document' && response.request().method() === 'POST');
    await page.route(receiptURL, route => holdReceipt ? route.fulfill({json:{state:'pending'}}) : route.continue());
    try {
      await paragraph().click(); await page.keyboard.press('End'); await page.keyboard.type(' Rejected edit.');
      const posted = saveResponse();
      await save();
      const candidate = await (await posted).json();
      expect(candidate.pendingLocalWrite).toBe(true);
      if (closeBeforeReceipt) {
        await page.getByRole('button', {name:'Close ' + name, exact:true}).click();
        await expect(page.getByRole('tab', {name, exact:true})).toHaveCount(0);
      } else {
        await paragraph().click(); await page.keyboard.press('End'); await page.keyboard.type(' Newer text.');
      }
      let receipt;
      await expect.poll(async () => {
        receipt = await (await page.request.get(origin + '/api/local-write-status?path=' +
          encodeURIComponent(path) + '&revision=' + candidate.revision)).json();
        return receipt.state;
      }).toBe('rejected');
      expect(receipt.revision).toBe(original.revision);
      expect(await savedAt(path)).toBeNull();
      expect((await read(path)).source).toBe(original.source);
      // Another window can have recorded a previous section while verification was pending.
      if (!closeBeforeReceipt) await page.evaluate(path => {
        const key = "litzio.recentDocuments.v1";
        const entries = JSON.parse(localStorage.getItem(key));
        Object.assign(entries.find(entry => entry.path === path), { savedAt: 1, section: '[1,"Previous"]' });
        localStorage.setItem(key, JSON.stringify(entries));
      }, path);
      holdReceipt = false;
      if (closeBeforeReceipt) {
        await openDocument(page, path);
        const prompt = page.getByTestId('recovery-prompt');
        await expect(prompt).toContainText(name);
        await prompt.getByRole('button', {name:'Restore work', exact:true}).click();
        await expect(paragraph()).toHaveText('First paragraph. Rejected edit.');
      } else {
        await expect(page.getByTestId('status')).toHaveAttribute('data-operation', 'save-failed');
        await expect(paragraph()).toHaveText('First paragraph. Rejected edit. Newer text.');
        await expect(page.locator('.save-error-content')).toContainText('Block 1 (paragraph)');
        await page.locator('.save-error-details summary').click();
        await expect(page.locator('.save-error-details')).toContainText(receipt.reason);
        const retry = saveResponse();
        await page.getByTestId('save').click();
        const refused = await retry;
        expect(refused.status()).toBe(400);
        expect(await refused.json()).toMatchObject({error:receipt.reason, failure:receipt.failure});
        expect(refused.request().postDataJSON().revision).toBe(original.revision);
        expect(refused.request().postDataJSON().base.savedEdits).toBeUndefined();
        expect(await savedSection(path)).toBe('[1,"Previous"]');
        await expect(page.getByTestId('status')).toHaveAttribute('data-operation', 'save-failed');
        await expect(paragraph()).toHaveText('First paragraph. Rejected edit. Newer text.');
      }
      const accepted = saveResponse();
      await save();
      expect((await (await accepted).json()).pendingLocalWrite).toBeUndefined();
      expect((await read(path)).source).toContain(closeBeforeReceipt ? 'Rejected edit.' : 'Rejected edit. Newer text.');
      await expect.poll(async () => (await recoveryRecords(page)).some(record => record.path === path)).toBe(false);
      await expect.poll(() => savedSection(path)).toBe(closeBeforeReceipt ? '[1,"Recovery"]' : undefined);
      check(closeBeforeReceipt ? 'closedTabRestoresRejectedEdit' : 'liveTabKeepsRejectedAndNewerEdits', true);
    } finally { await page.unroute(receiptURL); }
  }

  for (const outcome of ['matched', 'changed', 'refused']) {
    const name = 'reopen-' + outcome + '.md';
    const path = [root, 'tmp', 'save-session', name].join(separator);
    await open(path);
    let reopening = false;
    const receiptURL = '**/api/local-write-status?*';
    const previewURL = '**/api/document-source?recovery=1';
    const record = async () => (await recoveryRecords(page)).find(record => record.path === path);
    const stats = async () => (await page.request.get(origin + '/api/local-write-statistics')).json();
    await page.route(receiptURL, route => route.fulfill({json:{state:reopening ? 'done' : 'pending'}}));
    try {
      await paragraph().click(); await page.keyboard.press('End'); await page.keyboard.type(' Before restarting.');
      const posted = page.waitForResponse(response => response.url() === origin + '/api/document' && response.request().method() === 'POST');
      await save();
      const candidate = await (await posted).json();
      expect(candidate.pendingLocalWrite).toBe(true);
      expect((await record()).snapshot.candidateRevision).toBe(candidate.revision);
      await page.getByRole('button', {name:'Close ' + name, exact:true}).click();
      await expect(page.getByRole('tab', {name, exact:true})).toHaveCount(0);
      // Let the actual comparison settle, then substitute the new Host's unknown receipt in the renderer.
      await expect.poll(async () => (await (await page.request.get(origin + '/api/local-write-status?path=' +
        encodeURIComponent(path) + '&revision=' + candidate.revision)).json()).verified).toBe(true);
      const candidateDisk = await read(path);
      expect(candidateDisk.revision).toBe(candidate.revision);
      if (outcome === 'changed') {
        const outside = await page.request.post(origin + '/api/document', {headers:{Origin:origin}, data:{
          path, revision:candidate.revision, base:{source:candidateDisk.source}, title:null,
          paragraphs:[{path:[2], content:[{kind:'text', text:'External change.'}]}],
        }});
        expect(outside.ok()).toBe(true);
      }
      const disk = await read(path);
      const beforeStats = await stats();
      if (outcome === 'refused') {
        // The real full preview rejects an empty paragraph even with the candidate bytes on disk.
        await page.route(previewURL, async route => {
          const body = route.request().postDataJSON();
          const response = await route.fetch({postData:{...body, save:{...body.save, paragraphs:[{path:[1], content:[]}]}}});
          await route.fulfill({response});
        });
      }
      reopening = true;
      const previewed = page.waitForResponse(response => response.url() === origin + '/api/document-source?recovery=1');
      await openDocument(page, path);
      const response = await previewed;
      expect(response.ok()).toBe(true);
      expect(response.request().postDataJSON().save.paragraphs[0].content[0].text).toContain('Before restarting.');
      const preview = await response.json();
      expect(preview.disk.source).toBe(disk.source);
      const prompt = page.getByTestId('recovery-prompt');
      if (outcome === 'matched') {
        expect(preview.markdown).toBe(disk.source);
        await expect.poll(record).toBeUndefined();
        await expect(prompt).toHaveCount(0);
        await expect(paragraph()).toHaveText('First paragraph. Before restarting.');
      } else {
        if (outcome === 'refused') {
          expect(preview.error).toContain('empty paragraph cannot be saved');
          expect(preview.markdown).toBeUndefined();
          expect(preview.disk.revision).toBe(candidate.revision);
        } else {
          expect(preview.markdown).toBe(candidateDisk.source);
          expect(preview.disk.source).toContain('External change.');
        }
        await expect(prompt).toContainText(name);
        expect((await record()).snapshot.candidateRevision).toBe(candidate.revision);
        await prompt.getByRole('button', {name:'Not now', exact:true}).click();
      }
      expect((await read(path)).revision).toBe(disk.revision);
      expect(await stats()).toEqual(beforeStats);
      check('reopenWithoutReceipt-' + outcome, true);
    } finally {
      await page.unroute(previewURL);
      await page.unroute(receiptURL);
    }
  }
  // The receiving editor must save the transferred edit without another keystroke.
  const handoff = [root, 'tmp', 'save-session', 'handoff.md'].join(separator);
  await open(handoff);
  const section = () => savedSection(handoff);
  await paragraph().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Saved.');
  await save();
  await expect.poll(section).toBe('[1,"First"]');
  await page.locator('[data-document-tab][data-active=true] .document-editor > p').filter({hasText:'Two.'}).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Moved.');
  const dirty = {name:'handoff.md, Unsaved changes', exact:true};
  await page.getByRole('tab', dirty).click({button:'right'});
  const popup = page.waitForEvent('popup');
  await page.getByRole('menuitem', {name:'Move to new window', exact:true}).click();
  const child = await popup;
  try {
    await expect(child.getByRole('tab', dirty)).toBeVisible();
    await expect(child.locator('.document-editor')).toContainText('Two. Moved.');
    await child.getByTestId('save').click();
    await expect(child.getByTestId('status')).toHaveAttribute('data-operation', 'saved');
    expect((await read(handoff)).source).toContain('Two. Moved.');
    await expect.poll(section).toBe('[2,"Second"]');
    await child.locator('.document-editor > p').first().click();
    await child.keyboard.press('End');
    await child.keyboard.type(' Returned.');
    await child.getByRole('tab', dirty).click({button:'right'});
    await Promise.all([child.waitForEvent('close'),
      child.getByRole('menuitem', {name:'Return to main window', exact:true}).click()]);
    await expect(page.getByRole('tab', dirty)).toBeVisible();
    await save();
    expect((await read(handoff)).source).toContain('One. Saved. Returned.');
    await expect.poll(section).toBe('[1,"First"]');
  } finally { if (!child.isClosed()) await child.close(); }
  return result;
}
