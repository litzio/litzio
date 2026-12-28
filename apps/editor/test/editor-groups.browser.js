// Two independent visible documents; moving changes navigation, never editor identity.
async (page, { openPath, openDocument, waitForActivePath, activeDocument, expect, screenshots = false, pluginFixture, brand, removeTabFixture }) => {
  const check = (value, message) => { if (!value) throw new Error(message); };
  const origin = page.url().split('/').slice(0,3).join('/');
  const loaded = await (await page.request.get(`${origin}/api/document`, { headers: { Connection: "close" } })).json();
  const sep = loaded.path.includes('\\') ? '\\' : '/';
  const root = loaded.path.split(sep).slice(0, -4).join(sep);
  const file = name => [root, 'tmp', 'document-tabs', name].join(sep);
  const a = file('technical-1.md'), b = file('technical-2.md');
  const read = async path => (await page.request.get(`${origin}/api/document?path=${encodeURIComponent(path)}`, { headers: { Connection: "close" } })).json();
  const groups = () => page.locator('[data-editor-group]');
  const surface = id => page.locator(`[data-document-tab="${id}"]`);
  const explorerFile = path => page.getByTestId('sidebar').locator(`[role="treeitem"][data-path=${JSON.stringify(path)}]`);
  const dropIndicator = page.locator('.editor-tab-drop-indicator');
  const tabDrop = async (source, target, { edge, cancel, capture, whileDragging } = {}) => {
    await source.scrollIntoViewIfNeeded();
    const start = await source.boundingBox();
    const x = start.x + start.width / 2, y = start.y + start.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    try {
      await page.mouse.move(x, y + 12, { steps: 4 });
      // Scrolling the source into view can clip the destination tab into the neighboring group.
      // Aim within the visible part of the tab, where a user can actually drop.
      const end = edge ? await target.boundingBox() : await target.evaluate(tab => {
        const rect = tab.getBoundingClientRect(), list = tab.closest('[role="tablist"]').getBoundingClientRect();
        const x = Math.max(rect.left, list.left), width = Math.min(rect.right, list.right) - x;
        if (width <= 0) throw Error('Drop target is outside its tab list');
        return { x, width, y: rect.y, height: rect.height };
      });
      // Outside the former 64px strips but inside the outer thirds; 'center' joins the current group.
      const dropX = edge === 'right' ? end.x + end.width * 4 / 5 : edge === 'left' ? end.x + end.width / 5 :
        edge === 'center' ? end.x + end.width / 2 : end.x + end.width / 4;
      const dropY = end.y + (edge ? 90 : end.height / 2);
      await page.mouse.move(dropX, dropY, { steps: 10 });
      // Chromium needs another move over the destination to deliver dragover reliably.
      await page.mouse.move(dropX + 1, dropY);
      await expect(dropIndicator).toHaveAttribute('data-drop-kind', edge ? 'area' : 'tab');
      if (edge === 'left' || edge === 'right') {
        const area = await dropIndicator.boundingBox();
        const side = edge === 'left' ? area.x - end.x : end.x + end.width - area.x - area.width;
        check(Math.abs(area.width - end.width / 2) <= 1 && Math.abs(side) <= 1, `Split preview does not cover the ${edge} half`);
      }
      if (capture) await page.screenshot({ path: `tmp/drag-tabs-2200-${capture}.png` });
      await whileDragging?.();
      if (cancel) await page.keyboard.press('Escape');
    } finally {
      await page.mouse.up();
    }
    await expect(dropIndicator).toBeHidden();
  };
  const rowOf = async id => page.locator('[data-editor-group]').filter({ has: page.locator(`#tab-${id}`) });
  const context = async (id, label) => {
    await page.locator(`#tab-${id}`).click({button:'right'});
    await page.getByRole('menuitem',{name:label,exact:true}).click();
    await page.getByRole('menu').waitFor({state:'detached'});
  };
  const command = async name => {
    await page.keyboard.press('Control+Slash');
    const dialog = page.getByRole('dialog',{name:'Command center',exact:true});
    await dialog.getByRole('combobox').fill(`> ${name}`);
    await dialog.getByRole('option',{name,exact:true}).click();
    await dialog.waitFor({state:'detached'});
  };
  await page.setViewportSize({width:1440,height:900});
  await page.getByRole('button',{name:'Close technical-document.md',exact:true}).click();
  await openPath(page,a);
  const aid = await activeDocument(page).getAttribute('data-document-tab');
  await surface(aid).locator('.document-editor').evaluate(n => {
    window.groupEditorA = n.editor;
    n.editor.commands.insertContentAt(1,'Group A ');
  });
  const equation = surface(aid).locator('[data-block="equation"]');
  await equation.hover(); await equation.getByRole('button',{name:'Equation properties',exact:true}).click();
  await page.locator('[data-block="equation"][data-editing="true"]').getByTestId('equation-edit-source').click();
  await surface(aid).getByTestId('equation-latex').fill('Group A property draft');
  await openPath(page,b);
  const bid = await activeDocument(page).getAttribute('data-document-tab');
  await surface(bid).locator('.document-editor').evaluate(n => {
    window.groupEditorB = n.editor;
    n.editor.commands.insertContentAt(1,'Group B ');
  });
  const state = async (id, key) => surface(id).locator('.document-editor').evaluate((n,key) => ({
    same:n.editor === window[key], json:JSON.stringify(n.editor.getJSON()), selection:n.editor.state.selection.toJSON(),
  }),key);
  const beforeA = await state(aid,'groupEditorA'), beforeB = await state(bid,'groupEditorB');
  let loads = 0;
  const count = request => {
    if (request.method() === 'GET' && [a,b].includes(decodeURIComponent(request.url().split('?path=')[1] ?? '').split('&')[0])) loads++;
  };
  page.on('request',count);
  await context(aid,'Open to the right');
  await expect(groups()).toHaveCount(2);
  check(await surface(aid).isVisible() && await surface(bid).isVisible(), 'Both group documents must be visible');
  check(JSON.stringify(await state(aid,'groupEditorA')) === JSON.stringify(beforeA) &&
    JSON.stringify(await state(bid,'groupEditorB')) === JSON.stringify(beforeB), 'Splitting recreated an editor or changed selection/content');
  check(await surface(aid).getByTestId('equation-latex').inputValue() === 'Group A property draft', 'Splitting lost the property draft');
  const geometry = await page.evaluate(() => [...document.querySelectorAll('.document-scroll[data-visible="true"]')].map(n => {
    const r = n.getBoundingClientRect(); return {x:r.x,right:r.right,width:r.width,top:r.top,bottom:r.bottom};
  }));
  const sorted = [...geometry].sort((a,b)=>a.x-b.x);
  check(sorted.every(r=>r.width>=432 && r.bottom===900) && Math.abs(sorted[1].x-sorted[0].right-1)<1,
    `Group viewports are not bounded independent columns: ${JSON.stringify(geometry)}`);
  const left = await rowOf(bid), right = await rowOf(aid);
  // Review #718: a real selection at the first paragraph's right edge must expose
  // the entire toolbar inside its owning group, including its trailing actions.
  await surface(bid).locator('.document-editor').evaluate(n => {
    let range;
    n.editor.state.doc.descendants((node,pos) => {
      if (range || !node.isText || !node.text.includes('DC-link voltage')) return;
      const from = pos + node.text.indexOf('link'); range = {from,to:from+4};
    });
    if (!range) throw new Error('Toolbar reproduction text is missing');
    n.editor.view.focus(); n.editor.commands.setTextSelection(range);
  });
  const toolbar = surface(bid).getByTestId('selection-toolbar');
  const overlayBounds = async (overlay,label,allControls=false,ownerId) => {
    await overlay.waitFor();
    const result = await overlay.evaluate((n,ownerId) => {
      const viewport=ownerId ? document.querySelector(`[data-document-tab="${ownerId}"]`) : n.closest('.document-scroll'), group=viewport.getBoundingClientRect(), rect=n.getBoundingClientRect();
      const left=group.left+viewport.clientLeft, top=group.top+viewport.clientTop;
      return {group:{left,top,right:Math.min(group.right,left+viewport.clientWidth),bottom:Math.min(group.bottom,top+viewport.clientHeight)},
        overlay:{left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom,width:rect.width},
        // Hit-test interactive controls, excluding the combobox's hidden bookkeeping input.
        controls:[...n.querySelectorAll('button,input,select')].filter(control=>control.tabIndex>=0 && !control.disabled && control.getClientRects().length).map(control=>{
          const r=control.getBoundingClientRect();
          return {name:control.getAttribute('aria-label')??control.textContent,reachable:control.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
        })};
    },ownerId);
    check(result.overlay.left>=result.group.left && result.overlay.right<=result.group.right && result.overlay.top>=result.group.top && result.overlay.bottom<=result.group.bottom &&
      (!allControls || result.controls.every(control=>control.reachable)), `${label} is clipped: ${JSON.stringify(result)}`);
    return result;
  };
  await toolbar.waitFor();
  if (screenshots) await page.screenshot({path:'tmp/visual-refinement/groups-toolbar-1440.png'});
  const toolbarGeometry = await overlayBounds(toolbar,'Group toolbar',true);
  // Tab reaches every formatting action; Enter on Cross-reference, before the trailing Endnote, opens a usable form.
  const toolbarButtons=toolbar.getByRole('button');
  await page.keyboard.press('Tab');
  for (let index=0;index<await toolbarButtons.count();index++) {
    await expect(toolbarButtons.nth(index)).toBeFocused();
    if (index+1<await toolbarButtons.count()) await page.keyboard.press('Tab');
  }
  // Back past Highlight and Endnote, the last two buttons.
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Shift+Tab');
  await expect(toolbar.getByRole('button',{name:'Cross-reference',exact:true})).toBeFocused();
  await page.keyboard.press('Enter');
  await overlayBounds(surface(bid).getByTestId('reference-form'),'Keyboard reference form',true);
  await page.keyboard.press('Escape');
  await toolbar.getByRole('button',{name:'Cross-reference',exact:true}).click();
  await overlayBounds(surface(bid).getByTestId('reference-form'),'Pointer reference form',true);
  await page.keyboard.press('Escape');
  await toolbar.getByRole('button',{name:'Link',exact:true}).click();
  await overlayBounds(surface(bid).getByTestId('link-form'),'Link form',true);
  await page.keyboard.press('Escape');
  await surface(bid).locator('.document-editor').evaluate(n=>{
    n.editor.commands.setTextSelection(n.editor.state.selection.to); n.editor.view.focus();
  });
  await command('Insert citation…');
  await overlayBounds(surface(bid).getByTestId('citation-form'),'Citation form',true);
  await page.keyboard.press('Escape');
  // #782: the other group's forms use its own content viewport as well.
  await surface(aid).locator('.document-editor').evaluate(n => {
    let range;
    n.editor.state.doc.descendants((node,pos) => {
      if (range || !node.isText || !node.text.includes('DC-link voltage')) return;
      const from=pos+node.text.indexOf('link'); range={from,to:from+4};
    });
    if (!range) throw Error('Right group reference text missing');
    n.editor.view.focus(); n.editor.commands.setTextSelection(range);
  });
  const rightToolbar=surface(aid).getByTestId('selection-toolbar');
  // This group is still scrolled to its equation draft: selecting text headlessly
  // does not reveal it. Offscreen tools must stay hidden until the anchor is shown.
  await expect(rightToolbar).toBeHidden();
  await surface(aid).locator('.document-editor').evaluate(n => n.editor.commands.scrollIntoView());
  await rightToolbar.getByRole('button',{name:'Cross-reference',exact:true}).click();
  await overlayBounds(surface(aid).getByTestId('reference-form'),'Right group reference form',true);
  await page.keyboard.press('Escape');
  await rightToolbar.getByRole('button',{name:'Link',exact:true}).click();
  await overlayBounds(surface(aid).getByTestId('link-form'),'Right group link form',true);
  await page.keyboard.press('Escape');
  // Restore the left caret for the existing slash/menu checks below.
  await surface(bid).locator('.document-editor').evaluate(n=>n.editor.view.focus());
  // A slash query at the same paragraph edge includes existing long reference labels.
  await page.keyboard.type(' /');
  const slashMenu=page.getByRole('menu',{name:'Insert block',exact:true});
  await overlayBounds(slashMenu,'Slash menu',false,bid);
  await page.keyboard.press('ArrowDown');
  const activeSlash=slashMenu.locator('.active');
  check(await activeSlash.evaluate(n=>{
    const r=n.getBoundingClientRect(); return n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }), 'The active slash command is clipped');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace');
  await surface(bid).locator('.paragraph').first().hover();
  await surface(bid).getByRole('button',{name:/^Move paragraph block /}).first().click();
  const blockMenu=page.getByRole('menu',{name:'Block actions',exact:true});
  await overlayBounds(blockMenu,'Block menu',false,bid);
  await page.keyboard.press('ArrowUp');
  check(await blockMenu.evaluate(n=>{
    const focused=document.activeElement, r=focused.getBoundingClientRect();
    return n.contains(focused) && focused.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }), 'The focused block command is clipped');
  await page.keyboard.press('Escape');
  check((await state(bid,'groupEditorB')).json===beforeB.json,'Overlay checks changed document content');
  await surface(bid).locator('.document-editor').evaluate((n,selection)=>n.editor.commands.setTextSelection(selection),beforeB.selection);
  await page.locator(`#tab-${aid}`).focus();
  // A user can focus the other visible editor while an Explorer Open is waiting for the Host.
  const waitingPath = file('technical-3.md');
  let release, arrived;
  const gate = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { arrived = resolve; });
  const hold = async route => {
    if (decodeURIComponent(route.request().url().split('?path=')[1] ?? '').split('&')[0] !== waitingPath) return route.continue();
    arrived(); await gate; await route.continue();
  };
  await page.route('**/api/document?path=*',hold);
  await page.getByTestId('sidebar').locator(`[role="treeitem"][data-path=${JSON.stringify(waitingPath)}]`).click();
  await started;
  try {
    await surface(bid).locator('.document-editor').focus();
    check(await surface(bid).getAttribute('data-active') === 'true', 'Focus stayed in the opening group after the user focused the other visible editor');
  } finally { release(); }
  await expect(page).toHaveTitle('technical-3.md — Litzio');
  await page.unroute('**/api/document?path=*',hold);
  await page.getByRole('button',{name:'Close technical-3.md',exact:true}).click();
  await expect(surface(aid)).toBeVisible();
  // Click the nonfocused group's Save. It must use its own active session, not the old focus.
  await left.getByTestId('save').click();
  await expect(left.getByTestId('status')).toHaveAttribute('data-operation','saved');
  check((await read(b)).source.includes('Group B ') && !(await read(a)).source.includes('Group A '), 'Group Save wrote the wrong file');
  await surface(bid).locator('.document-editor').focus();
  await surface(bid).locator('.document-editor').evaluate(n => n.editor.commands.insertContentAt(1,'Shortcut B '));
  await page.keyboard.press('Control+s');
  await expect(left.getByTestId('status')).toHaveAttribute('data-operation','saved');
  check((await read(b)).source.includes('Shortcut B ') && !(await read(a)).source.includes('Group A '), 'Save shortcut ignored the focused group');
  await right.getByTestId('view-source').click();
  await expect(surface(aid).getByTestId('source-view')).toBeVisible();
  check(await surface(bid).locator('.document-editor').isVisible(), 'Source changed the other group');
  await right.getByTestId('view-visual').click();
  await surface(aid).getByTestId('equation-cancel').click();
  // Command Center and Outline use focus, including a move from the other visible editor.
  const panel = page.getByTestId('document-panel');
  const expectDockedOutlineIn = async (side, rightId = aid) => {
    const focusedRow = (side === 'left' ? left : right).locator('.document-tab-row');
    const otherRow = (side === 'left' ? right : left).locator('.document-tab-row');
    const background = row => row.evaluate(node => getComputedStyle(node).backgroundColor);
    await expect.poll(() => background(focusedRow)).not.toBe(await background(otherRow));
    await expect(focusedRow.getByRole('tablist', {name:'Documents'})).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(panel).toBeVisible();
    await expect(panel).not.toHaveClass(/document-panel--overlay/);
    const boxes = await page.evaluate(({ leftId, rightId }) => {
      const box = selector => document.querySelector(selector)?.getBoundingClientRect();
      const lHead = box('[data-editor-group]:first-child'), rHead = box('[data-editor-group]:last-child');
      const lBody = box(`[data-document-tab="${leftId}"]`), rBody = box(`[data-document-tab="${rightId}"]`);
      const p = box('[data-testid="document-panel"]');
      const d = box('.editor-group-resize');
      return { lHead, rHead, lBody, rBody, p, d, width: window.innerWidth };
    }, { leftId: bid, rightId });
    check(boxes.lBody.width >= 432 && boxes.rBody.width >= 432, `Groups fell below 432px: ${JSON.stringify(boxes)}`);
    check(Math.abs(boxes.lHead.left - boxes.lBody.left) < 1 && Math.abs(boxes.lHead.width - boxes.lBody.width) < 1 &&
      Math.abs(boxes.rHead.left - boxes.rBody.left) < 1 && Math.abs(boxes.rHead.width - boxes.rBody.width) < 1,
      `Headers and document viewports misaligned: ${JSON.stringify(boxes)}`);
    const dividerLine = boxes.d.left + 3;
    if (side === 'left') {
      check(Math.abs(boxes.p.left - boxes.lBody.right) < 1 && Math.abs(boxes.rBody.left - boxes.p.right - 1) < 1 &&
        boxes.p.right <= boxes.rBody.left && Math.abs(dividerLine - boxes.p.right) < 1 &&
        Math.abs(boxes.rBody.right - boxes.width) < 1,
        `Left-focused docked Outline must sit inside the left group beside its document: ${JSON.stringify(boxes)}`);
    } else {
      check(Math.abs(boxes.rBody.left - boxes.lBody.right - 1) < 1 && Math.abs(boxes.p.left - boxes.rBody.right) < 1 &&
        Math.abs(boxes.p.right - boxes.width) < 1 && Math.abs(dividerLine - boxes.lBody.right) < 1,
        `Right-focused docked Outline must sit inside the right group beside its document: ${JSON.stringify(boxes)}`);
    }
  };
  await surface(bid).locator('.document-editor').focus();
  await expect(page.getByTestId('outline').getByRole('button').first()).toContainText('Group B');
  await expectDockedOutlineIn('left');
  await command('View: Source');
  await expect(surface(bid).getByTestId('source-view')).toBeVisible();
  check(await surface(aid).locator('.document-editor').isVisible(), 'Command Center used another group');
  await left.getByTestId('view-visual').click();
  await surface(aid).locator('.document-editor').focus();
  await expect(page.getByTestId('outline').getByRole('button').first()).toContainText('Group A');
  await expectDockedOutlineIn('right');
  // When Outline was hidden in the previously focused group (a task tab), pressing into the left
  // document places Outline in the left group immediately rather than flashing it on the right edge.
  await page.getByRole('button', { name: 'Workflows', exact: true }).click();
  await expect(panel).toBeHidden();
  const leftEditorBox = await surface(bid).locator('.document-editor p').first().boundingBox();
  await page.mouse.move(leftEditorBox.x + 24, leftEditorBox.y + 8);
  await page.mouse.down();
  try {
    await expectDockedOutlineIn('left', 'workflows');
  } finally {
    await page.mouse.up();
  }
  await page.locator('#tab-workflows').press('Delete');
  await expect(surface(aid)).toBeVisible();
  await surface(bid).evaluate(n=>n.scrollTop=180);
  await surface(aid).evaluate(n=>n.scrollTop=420);
  check(await surface(bid).evaluate(n=>n.scrollTop) === 180 && await surface(aid).evaluate(n=>n.scrollTop) === 420, 'Group scrolling was coupled');
  // Reopening A through the existing Explorer entry moves its original tab into B's group.
  await page.locator(`#tab-${bid}`).click();
  await page.getByTestId('sidebar').locator(`[role="treeitem"][data-path=${JSON.stringify(a)}]`).click();
  await expect(groups()).toHaveCount(1);
  check(await page.locator(`#tab-${aid}`).count() === 1 && (await state(aid,'groupEditorA')).same, 'Ordinary Open duplicated an editor instead of moving it');
  check(loads === 0, 'Moving an open document reread it');
  page.off('request',count);
  await context(aid,'Open to the right');
  await expect(groups()).toHaveCount(2);
  if (screenshots) {
    await page.evaluate(()=>document.fonts.ready);
    await page.mouse.move(1439,899);
    await page.screenshot({path:'tmp/visual-refinement/groups-1440.png'});
  }
  // Resize below the minimum: keep both sessions and the focused A, then stay merged on widening.
  await page.getByRole('button',{name:'Close technical-1.md',exact:true}).click();
  const resizingDialog = page.getByRole('dialog',{name:'Save changes to “technical-1.md”?',exact:true});
  await expect(resizingDialog).toBeVisible();
  await page.setViewportSize({width:640,height:900});
  await expect.poll(async()=>{
    const box = await resizingDialog.boundingBox();
    return Math.abs(box.x+box.width-(640-16));
  }).toBeLessThan(1);
  await page.keyboard.press('Escape');
  await expect(resizingDialog).toBeHidden();
  await expect(groups()).toHaveCount(1);
  check(await activeDocument(page).getAttribute('data-document-tab') === aid &&
    (await state(aid,'groupEditorA')).same && (await state(bid,'groupEditorB')).same, 'Narrow merge lost focus or editor identity');
  check((await surface(aid).locator('.document-editor').innerText()).includes('Group A '), 'Narrow merge lost unsaved content');
  await page.locator(`#tab-${aid}`).click({button:'right'});
  await expect(page.getByRole('menuitem',{name:'Open to the right',exact:true})).toHaveAttribute('aria-disabled','true');
  await page.keyboard.press('Escape');
  if (screenshots) await page.screenshot({path:'tmp/visual-refinement/groups-640.png'});
  await page.setViewportSize({width:1440,height:900});
  await expect(groups()).toHaveCount(1);
  const tabA = page.locator(`#tab-${aid}`);
  const tabC = page.getByRole('tab', { name: 'technical-3.md', exact: true });
  await tabDrop(explorerFile(waitingPath), groups().first(), { edge: 'center' });
  await expect(groups()).toHaveCount(1);
  await expect(groups().first().getByRole('tab', { name: 'technical-3.md', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close technical-3.md', exact: true }).click();
  await tabDrop(explorerFile(waitingPath), groups().first(), { edge: 'right' });
  await expect(groups()).toHaveCount(2);
  await expect(groups().last().getByRole('tab', { name: 'technical-3.md', exact: true })).toBeVisible();
  const beforeDragA = await state(aid, 'groupEditorA');
  await tabDrop(tabA, tabC);
  await expect(groups().last().getByRole('tab')).toHaveText(['technical-1.md•', 'technical-3.md']);
  await expect(tabA).toBeFocused();
  check(JSON.stringify(await state(aid, 'groupEditorA')) === JSON.stringify(beforeDragA) &&
    (await surface(aid).locator('.document-editor').innerText()).includes('Group A '), 'Dragging discarded the original editor or its unsaved state');
  // The compact tablist can hide inactive tabs with Explorer and Outline docked.
  await page.setViewportSize({width:1920,height:900});
  await tabDrop(tabC, tabA);
  await expect(groups().last().getByRole('tab')).toHaveText(['technical-3.md', 'technical-1.md•']);
  await tabDrop(tabA, tabC, { cancel: true });
  await expect(groups().last().getByRole('tab')).toHaveText(['technical-3.md', 'technical-1.md•']);
  await page.setViewportSize({width:1440,height:900});
  await page.getByRole('button',{name:'Close technical-1.md',exact:true}).click();
  const splitDialog = page.getByRole('dialog',{name:'Save changes to “technical-1.md”?',exact:true});
  await expect(splitDialog).toBeVisible();
  const popup = await splitDialog.boundingBox();
  const lastTab = await tabA.boundingBox();
  check(popup.y > lastTab.y+lastTab.height && popup.x >= 720 && popup.x+popup.width <= 1440-16,
    'The right group confirmation must stay below its tab and inside the window');
  await page.keyboard.press('Escape');
  await expect(splitDialog).toBeHidden();
  await page.setViewportSize({width:1920,height:900});
  await context(aid, 'Move to other group');
  await page.getByRole('button', { name: 'Close technical-3.md', exact: true }).click();
  await tabDrop(explorerFile(waitingPath), groups().first(), { edge: 'left' });
  await expect(groups()).toHaveCount(2);
  await expect(groups().first().getByRole('tab', { name: 'technical-3.md', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close technical-3.md', exact: true }).click();
  await page.setViewportSize({width:1440,height:900});
  await page.locator(`#tab-${aid}`).click();
  await command('Open to the right');
  await expect(groups()).toHaveCount(2);
  await command('Undo');
  check(!(await surface(aid).locator('.document-editor').innerText()).includes('Group A ') &&
    (await surface(bid).locator('.document-editor').innerText()).includes('Shortcut B Group B '), 'Moving lost per-document Undo history');
  await command('Redo');
  check((await surface(aid).locator('.document-editor').innerText()).includes('Group A '), 'Moving lost per-document Redo history');
  await context(aid,'Move to other group');
  await expect(groups()).toHaveCount(1);
  await command('Open to the right');
  await expect(groups()).toHaveCount(2);
  // The separator aligns both headers and both mounted viewports at either minimum.
  const divider = page.getByRole('separator', { name: 'Editor group width', exact: true });
  const widths = async () => Promise.all([left, right].map(async group => (await group.boundingBox()).width));
  const drag = async (dx, preview = false) => {
    const { x, y, width, height } = await divider.boundingBox();
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + dx, y + height / 2, { steps: 8 });
    if (preview) {
      await expect.poll(async () => Math.abs((await divider.boundingBox()).x - x - dx)).toBeLessThan(1);
      check(Math.abs((await widths())[0] - initialWidth) < 1, 'Drag resized the group before release');
    }
    await page.mouse.up();
  };
  await page.setViewportSize({width:1920,height:900});
  await divider.dblclick();
  await expect.poll(async () => { const [a,b] = await widths(); return Math.abs(a-b); }).toBeLessThan(1);
  const [initialWidth] = await widths();
  await drag(100, true);
  await expect.poll(async () => Math.round((await widths())[0] - initialWidth)).toBe(100);
  await drag(900);
  await expect.poll(async () => (await widths())[1]).toBe(432);
  await drag(-1200);
  await expect.poll(async () => (await widths())[0]).toBe(432);
  for (const [group, id] of [[left, bid], [right, aid]]) {
    const header = await group.boundingBox(), body = await surface(id).boundingBox();
    check(Math.abs(header.x - body.x) < 1 && Math.abs(header.width - body.width) < 1,
      'Adjusted tab header and document viewport do not align');
  }
  await divider.dblclick();
  await expect.poll(async () => { const [a,b] = await widths(); return Math.abs(a-b); }).toBeLessThan(1);
  const centerWidth = (await widths())[0];
  await divider.press('ArrowRight');
  await expect.poll(async () => Math.round((await widths())[0] - centerWidth)).toBe(20);
  await expect(divider).toBeFocused();
  await expect(divider).toHaveAttribute('aria-valuemin', '432');
  await expect.poll(async () => Math.round(Number(await divider.getAttribute('aria-valuenow')) - centerWidth)).toBe(20);
  await context(aid,'Move to other group');
  await expect(groups()).toHaveCount(1);
  await context(aid,'Open to the right');
  await expect.poll(async () => Math.round((await widths())[0] - centerWidth)).toBe(20);
  await page.setViewportSize({width:1440,height:900});
  await expect.poll(async () => (await widths())[1]).toBe(432);
  await page.setViewportSize({width:1920,height:900});
  await expect.poll(async () => Math.round((await widths())[0] - centerWidth)).toBe(20);
  await page.getByRole('button',{name:'Full screen',exact:true}).click();
  await expect(groups().first()).toBeHidden();
  await expect(surface(aid)).toBeVisible();
  await expect(surface(bid)).toBeVisible();
  const fullWidth = Number(await divider.getAttribute('aria-valuenow'));
  await divider.press('ArrowLeft');
  await expect.poll(async () => Math.round(fullWidth - Number(await divider.getAttribute('aria-valuenow')))).toBe(20);
  await page.getByRole('button',{name:'Exit full screen',exact:true}).click();
  await expect(groups().first()).toBeVisible();
  await divider.dblclick();
  // With the left group focused, separator drag/keyboard and Document panel width resize keep Outline in the left group.
  await surface(bid).locator('.document-editor').focus();
  await expectDockedOutlineIn('left');
  const [leftStartWidth] = await widths();
  await drag(80);
  await expect.poll(async () => Math.round((await widths())[0] - leftStartWidth)).toBe(80);
  await expectDockedOutlineIn('left');
  await divider.press('ArrowRight');
  await expect.poll(async () => Math.round((await widths())[0] - leftStartWidth)).toBe(100);
  await expectDockedOutlineIn('left');
  const outlineResize = page.getByRole('separator', { name: 'Document panel width', exact: true });
  const beforeOutlineWidth = (await panel.boundingBox()).width;
  await outlineResize.focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => Math.round((await panel.boundingBox()).width - beforeOutlineWidth)).toBe(20);
  await expectDockedOutlineIn('left');
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => Math.round((await panel.boundingBox()).width - beforeOutlineWidth)).toBe(0);
  await expectDockedOutlineIn('left');
  await divider.dblclick();
  await expect.poll(async () => { const [a,b] = await widths(); return Math.abs(a-b); }).toBeLessThan(1);
  await page.setViewportSize({width:1440,height:900});
  // Each group closes through the ordinary dirty confirmation; cancellation retains both.
  await page.getByRole('button',{name:'Close technical-1.md',exact:true}).click();
  const unsaved = page.getByRole('dialog',{name:'Save changes to “technical-1.md”?',exact:true});
  await unsaved.getByRole('button',{name:'Cancel',exact:true}).click();
  check(await groups().count() === 2 && (await state(aid,'groupEditorA')).same, 'Cancel closed a dirty group');
  await page.getByRole('button',{name:'Close technical-1.md',exact:true}).click();
  await unsaved.getByRole('button',{name:"Don't save",exact:true}).click();
  await expect(groups()).toHaveCount(1);
  check(await activeDocument(page).getAttribute('data-document-tab') === bid && (await state(bid,'groupEditorB')).same, 'Empty-group close lost the surviving session');
  await command('Reopen closed tab');
  await waitForActivePath(page,a);
  await expect(activeDocument(page).locator('.document-editor')).not.toContainText('Group A ');
  await page.getByRole('button',{name:'Close technical-1.md',exact:true}).click();
  await expect(activeDocument(page)).toHaveAttribute('data-document-tab',bid);
  // The existing Explorer document menu also opens a previously unopened file to the right.
  const c = file('technical-3.md');
  await page.getByTestId('sidebar').locator(`[role="treeitem"][data-path=${JSON.stringify(c)}]`).click({button:'right'});
  await page.getByRole('menuitem',{name:'Open to the right',exact:true}).click();
  await expect(groups()).toHaveCount(2);
  await expect(page).toHaveTitle('technical-3.md — Litzio');
  // Selecting an opened Command Center document focuses its owner instead of moving it.
  await page.keyboard.press('Control+Slash');
  const center = page.getByRole('dialog',{name:'Command center',exact:true});
  await center.getByRole('combobox').fill('technical-2.md');
  await center.getByRole('option',{name:'technical-2.md',exact:true}).click();
  await center.waitFor({state:'detached'});
  check(await groups().count() === 2 && await activeDocument(page).getAttribute('data-document-tab') === bid,
    'Command Center moved an opened tab instead of focusing its group');
  // Existing navigation-only persistence is unchanged; split reload restores both in one group.
  await page.reload();
  await expect(page.getByTestId('status')).toHaveAttribute('data-operation','ready');
  check(await groups().count() === 1 && await page.getByRole('tablist',{name:'Documents',exact:true}).getByRole('tab').count() === 2,
    'Reload changed tab memory or restored an empty group');
  check((await activeDocument(page).locator('.document-editor').innerText()).includes('Shortcut B Group B '), 'Reload did not reopen the explicitly saved file');
  // Overflow belongs to each group independently of the other visible group.
  await page.setViewportSize({width:1280,height:900});
  const currentId = await activeDocument(page).getAttribute('data-document-tab');
  await context(currentId, 'Open to the right');
  // Below 1424px with split active, the overlay Outline also stays inside its focused group.
  const expectOverlayOutlineIn = async (side) => {
    await expect(panel).toBeVisible();
    await expect(panel).toHaveClass(/document-panel--overlay/);
    const boxes = await page.evaluate(() => {
      const lBody = document.querySelector('.document-scroll[data-visible="true"][data-group-index="0"]')?.getBoundingClientRect();
      const rBody = document.querySelector('.document-scroll[data-visible="true"][data-group-index="1"]')?.getBoundingClientRect();
      const p = document.querySelector('[data-testid="document-panel"]')?.getBoundingClientRect();
      const header = document.querySelector('.app-header')?.getBoundingClientRect();
      return { lBody, rBody, p, header };
    });
    check(Math.abs(boxes.p.top - boxes.header.bottom) < 1, `Overlay Outline must start below header: ${JSON.stringify(boxes)}`);
    if (side === 'left') {
      check(boxes.p.left >= boxes.lBody.left - 1 && Math.abs(boxes.p.right - boxes.lBody.right) < 1 && boxes.p.right <= boxes.rBody.left,
        `Left overlay Outline must stay inside the left group without covering the right group: ${JSON.stringify(boxes)}`);
    } else {
      check(boxes.p.left >= boxes.rBody.left - 1 && Math.abs(boxes.p.right - boxes.rBody.right) < 1 && boxes.p.left >= boxes.lBody.right,
        `Right overlay Outline must stay inside the right group without covering the left group: ${JSON.stringify(boxes)}`);
    }
  };
  await groups().first().getByRole('tab').first().click();
  await groups().first().getByRole('button', { name: 'Outline', exact: true }).click();
  await expectOverlayOutlineIn('left');
  await groups().last().getByRole('tab').first().click();
  await expectOverlayOutlineIn('right');
  await panel.getByRole('tab', { name: 'Outline', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(groups().last().getByRole('button', { name: 'Outline', exact: true })).toBeFocused();
  for (let i=4;i<=6;i++) {
    const path=file(`technical-${i}.md`);
    await openDocument(page,path);
    await waitForActivePath(page,path);
    await expect(groups().last().getByTestId('status')).toHaveAttribute('data-operation','ready');
  }
  const owner = groups().last();
  await owner.getByRole('button',{name:/^Hidden tabs:/}).click();
  const choice=page.getByRole('menuitem').first();
  const chosen=await choice.getAttribute('title');
  await choice.click();
  await expect(owner.locator('.document-tab[data-selected="true"]')).toHaveAttribute('title',chosen);
  check(await owner.locator('.document-tab[data-selected="true"]').evaluate(n=>{
    const r=n.getBoundingClientRect(), b=n.parentElement.getBoundingClientRect();
    return r.left>=b.left-1 && r.right<=b.right+1;
  }), 'Split overflow selection did not reveal its active tab');
  const tab = n => owner.getByRole('tab', {name:new RegExp('^technical-' + n + '[.]md')});
  const closeFrom = async (target, action) => {
    await target.click({button:'right'});
    await page.getByRole('menuitem', {name:action, exact:true}).click();
  };
  const opposite = await groups().first().getByRole('tab').getAttribute('id');
  await owner.getByRole('tab').first().click({button:'right'});
  await expect(page.getByRole('menuitem', {name:'Close to the Left', exact:true})).toBeDisabled();
  await page.keyboard.press('Escape');
  await closeFrom(tab(5), 'Close to the Right');
  await expect(tab(6)).toHaveCount(0);
  await closeFrom(tab(4), 'Close to the Left');
  await expect(owner.getByRole('tab')).toHaveCount(2);
  await tab(4).click();
  await activeDocument(page).locator('.document-editor').evaluate(n => n.editor.commands.insertContentAt(1,'Keep this change. '));
  await page.getByRole('treeitem', {name:'technical-6.md', exact:true}).click();
  await expect(tab(6)).toHaveAttribute('aria-selected','true');
  await closeFrom(tab(5), 'Close Others');
  await page.getByRole('dialog').getByRole('button', {name:'Cancel', exact:true}).click();
  await expect(tab(4)).toHaveAccessibleName(/Unsaved changes/);
  await expect(tab(5)).toHaveCount(1);
  await expect(tab(6)).toHaveCount(0);
  await expect(groups().first().getByRole('tab')).toHaveAttribute('id',opposite);
  // The Explorer watcher can remove the source before the browser delivers dragend.
  const originalA = (await read(a)).source;
  try {
    await tabDrop(explorerFile(a), groups().first().getByRole('tab'), {
      cancel: true,
      async whileDragging() {
        removeTabFixture();
        await expect(explorerFile(a)).toHaveCount(0);
        await expect(dropIndicator).toBeHidden();
        // Leaving this flag enabled also disables pointer input in document preview frames.
        await expect(page.locator('.app-shell')).not.toHaveAttribute('data-tab-dragging');
      },
    });
  } finally {
    removeTabFixture(originalA);
  }
  await expect(explorerFile(a)).toBeVisible();
  if (screenshots) {
    const dir = 'docs/design/assets/outline-in-group-2148';
    const headers = { Connection: 'close', Origin: origin };
    const setUi = async (theme, width, height) => {
      await page.evaluate(({ prefix, theme }) => {
        localStorage.setItem(prefix + '.uiLanguage', 'ko');
        localStorage.setItem(prefix + '.theme', theme);
      }, { prefix: brand.storagePrefix, theme });
      await page.setViewportSize({ width, height });
    };
    const snap = async (name) => {
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(1, 1);
      await page.screenshot({ path: `${dir}/${name}.png` });
    };
    try {
      // Capture the drag affordances before the existing multi-viewport Outline sweep.
      const cleanRight = file('technical-3.md');
      await page.evaluate(({ prefix, path }) => {
        localStorage.setItem(prefix + '.openTabs.v2', JSON.stringify({ paths: [path], activePath: path }));
        localStorage.removeItem(prefix + '.splitRatio');
        localStorage.removeItem(prefix + '.document-panelWidth');
      }, { prefix: brand.storagePrefix, path: a });
      await setUi('light', 1440, 900);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
      await expect(explorerFile(cleanRight)).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await tabDrop(explorerFile(cleanRight), groups().first(), { edge: 'right', capture: '1440-edge-light' });
      await expect(groups()).toHaveCount(2);
      const leftCaptureTab = page.getByRole('tab', { name: 'technical-1.md', exact: true });
      const rightCaptureTab = page.getByRole('tab', { name: 'technical-3.md', exact: true });
      await tabDrop(rightCaptureTab, leftCaptureTab, { cancel: true, capture: '1440-tab-light' });
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page.screenshot({ path: 'tmp/drag-tabs-2200-1920-groups-light.png' });
      await page.evaluate(prefix => {
        localStorage.setItem(prefix + '.theme', 'dark');
        document.documentElement.dataset.theme = 'dark';
      }, brand.storagePrefix);
      await page.setViewportSize({ width: 1440, height: 900 });
      await tabDrop(rightCaptureTab, leftCaptureTab, { cancel: true, capture: '1440-tab-dark' });
      await page.evaluate(({ prefix, path }) => {
        localStorage.setItem(prefix + '.openTabs.v2', JSON.stringify({ paths: [path], activePath: path }));
      }, { prefix: brand.storagePrefix, path: a });
      // 1) Single group (unchanged) + 640px check
      for (const [label, width, height] of [['1440', 1440, 900], ['1920', 1920, 1080]]) {
        for (const theme of ['light', 'dark']) {
          await setUi(theme, width, height);
          await page.reload();
          await page.locator('[data-testid="status"][data-operation="ready"]').waitFor({ state: 'attached' });
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          await expect(page.getByTestId('document-panel')).toBeVisible();
          await snap(`single-group-${label}-${theme}`);
        }
      }
      await setUi('dark', 640, 900);
      await page.reload();
      await page.locator('[data-testid="status"][data-operation="ready"]').waitFor({ state: 'attached' });
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await snap('single-group-640-dark');

      // 2) Split: left doc + right doc (left focus and right focus; use unedited technical-3.md)
      await page.evaluate(({ prefix, paths }) => {
        localStorage.setItem(prefix + '.openTabs.v2', JSON.stringify({ paths, activePath: paths[0] }));
      }, { prefix: brand.storagePrefix, paths: [a, cleanRight] });
      await setUi('light', 1440, 900);
      await page.reload();
      await page.locator('[data-testid="status"][data-operation="ready"]').waitFor({ state: 'attached' });
      await page.getByRole('tab', { name: 'technical-3.md', exact: true }).click({ button: 'right' });
      await page.getByRole('menuitem', { name: '오른쪽에 열기', exact: true }).click();
      await expect(groups()).toHaveCount(2);
      for (const [label, width, height] of [['1440', 1440, 900], ['1920', 1920, 1080]]) {
        for (const theme of ['light', 'dark']) {
          await page.evaluate(({ prefix, theme }) => {
            localStorage.setItem(prefix + '.theme', theme);
            document.documentElement.dataset.theme = theme;
          }, { prefix: brand.storagePrefix, theme });
          await page.setViewportSize({ width, height });
          await expect(groups()).toHaveCount(2);
          await page.getByRole('tab', { name: 'technical-1.md', exact: true }).click();
          await expect(page.getByTestId('document-panel')).toBeVisible();
          await snap(`split-doc-doc-left-${label}-${theme}`);
          await page.getByRole('tab', { name: 'technical-3.md', exact: true }).click();
          await expect(page.getByTestId('document-panel')).toBeVisible();
          await snap(`split-doc-doc-right-${label}-${theme}`);
        }
      }

      // 3) Split: left doc (focused) + right plugin screen
      const pluginRoute = route => route.fulfill({
        json: {
          screens: [{
            plugin: 'sample.review',
            id: 'main',
            title: '검토 도구',
            icon: 'file-text',
            primary: true,
            entry: 'screen.js',
            codeRevision: 'v1',
            code: `export default function (React) {
              return function Screen({ ui }) {
                return React.createElement(ui.ScreenLayout, {
                  details: "technical-1.md",
                  status: React.createElement(ui.Status, { tone: "ok", label: "준비됨" }),
                  actions: React.createElement(ui.Button, { variant: "outline", size: "sm" }, "다시 확인"),
                },
                  React.createElement(ui.Section, { title: "검토 항목" },
                    React.createElement(ui.Row, { label: "제목 구조" }, React.createElement(ui.Status, { tone: "ok", label: "확인됨", variant: "plain" })),
                    React.createElement(ui.Row, { label: "그림 참조" }, React.createElement(ui.Status, { tone: "ok", label: "1건 연결됨", variant: "plain" })),
                    React.createElement(ui.Row, { label: "수식 번호" }, React.createElement(ui.Status, { tone: "neutral", label: "대기", variant: "plain" })),
                  )
                );
              };
            }`,
          }],
        },
      });
      await page.route('**/api/plugin-screens', pluginRoute);
      await page.evaluate(({ prefix, path }) => {
        localStorage.setItem(prefix + '.openTabs.v2', JSON.stringify({ paths: [path], activePath: path }));
      }, { prefix: brand.storagePrefix, path: a });
      await setUi('light', 1440, 900);
      await page.reload();
      await page.locator('[data-testid="status"][data-operation="ready"]').waitFor({ state: 'attached' });
      const pluginBtn = page.getByTestId('activity-bar').getByRole('button', { name: '검토 도구', exact: true });
      await expect(pluginBtn).toBeVisible();
      await pluginBtn.click();
      await expect(page.getByTestId('view-workspace')).toBeVisible();
      await page.getByRole('tab', { name: '검토 도구', exact: true }).click({ button: 'right' });
      await page.getByRole('menuitem', { name: '오른쪽에 열기', exact: true }).click();
      await expect(groups()).toHaveCount(2);
      await page.getByRole('tab', { name: 'technical-1.md', exact: true }).click();
      await expect(page.getByTestId('document-panel')).toBeVisible();
      for (const [label, width, height] of [['1440', 1440, 900], ['1920', 1920, 1080]]) {
        for (const theme of ['light', 'dark']) {
          await page.evaluate(({ prefix, theme }) => {
            localStorage.setItem(prefix + '.theme', theme);
            document.documentElement.dataset.theme = theme;
          }, { prefix: brand.storagePrefix, theme });
          await page.setViewportSize({ width, height });
          await page.getByRole('tab', { name: 'technical-1.md', exact: true }).click();
          await expect(page.getByTestId('document-panel')).toBeVisible();
          await snap(`split-doc-plugin-${label}-${theme}`);
        }
      }
      await page.unroute('**/api/plugin-screens', pluginRoute);
    } finally {
      await page.evaluate(prefix => {
        localStorage.setItem(prefix + '.uiLanguage', 'en');
        localStorage.setItem(prefix + '.theme', 'light');
      }, brand.storagePrefix);
    }
  }
  return {geometry, toolbarGeometry, retainedEditors:true, independentSaveSourceOutline:true, narrowMerge:true};
}
