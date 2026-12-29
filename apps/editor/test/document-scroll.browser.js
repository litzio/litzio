// Container-specific boundaries; existing navigation/authoring scenarios keep their assertions.
async (page, { openPath, expect, screenshots, waitForExplorerLayout }) => {
  await page.setViewportSize({width:1440, height:900});
  const origin = page.url().split('/').slice(0, 3).join('/');
  const loaded = await (await page.request.get(`${origin}/api/document`, { headers: { Connection: "close" } })).json();
  const sep = loaded.path.includes('\\') ? '\\' : '/';
  const root = loaded.path.split(sep).slice(0, -4).join(sep);
  await openPath(page, [root, 'tmp', 'outline', 'outline.md'].join(sep));
  const viewport = page.locator('.document-scroll[data-active="true"]');
  await expect(viewport).toHaveCount(1);
  await page.evaluate(async () => { await document.fonts.ready; document.activeElement?.blur(); });
  // Overflow changes must not move the paper, tab actions or either panel (#1183).
  const layout = () => viewport.evaluate(node => {
    const rect = selector => { const {x,width} = document.querySelector(selector).getBoundingClientRect(); return {x,width}; };
    return {gutter:node.offsetWidth-node.clientWidth, paper:rect('.document-scroll[data-active="true"] .document-column'),
      header:rect('.app-header'), panel:rect('.document-panel'), sidebar:rect('.sidebar')};
  });
  const scrollbar = page.locator('.document-scroll-frame:not([hidden]) .scrollbar');
  await expect(scrollbar).toBeVisible();
  const longLayout = await layout();
  expect(longLayout.gutter, 'Overlay scrollbar must not consume native layout width').toBe(0);
  await openPath(page, [root,'tmp','read-view','other.md'].join(sep));
  await expect(scrollbar).toHaveCount(0);
  await expect.poll(layout).toEqual(longLayout);
  await page.getByRole('button', {name:'Close other.md',exact:true}).click();
  // Two open folders scroll together. Change only the available height, keeping the same rows.
  const sidebar = page.getByTestId('sidebar');
  const folders = sidebar.locator('.sidebar-host');
  const row = sidebar.getByRole('treeitem', {name:'outline.md',exact:true}).locator('.sidebar-tree-name');
  const rowBounds = () => row.evaluate(node => {
    const {x,width} = node.getBoundingClientRect();
    return {x,width};
  });
  const overflows = () => folders.evaluate(node => node.scrollHeight > node.clientHeight);
  expect(await overflows()).toBe(false);
  const full = await rowBounds();
  expect(await row.evaluate(node => node.scrollWidth <= node.clientWidth), 'The short filename must fit').toBe(true);
  await page.setViewportSize({width:1440,height:240});
  await expect.poll(overflows).toBe(true);
  expect(await rowBounds()).toEqual(full);
  const grip = sidebar.getByRole('separator');
  const bar = sidebar.locator('.scrollbar:visible');
  await expect(bar).toHaveCount(1);
  const track = await bar.boundingBox(), separator = await grip.boundingBox();
  expect(track.x+track.width).toBeLessThanOrEqual(separator.x);
  const drag = async (target, dx, dy) => {
    const {x,y,width,height} = await target.boundingBox();
    await page.mouse.move(x+width/2,y+height/2);
    await page.mouse.down();
    try { await page.mouse.move(x+width/2+dx,y+height/2+dy,{steps:6}); }
    finally { await page.mouse.up(); }
  };
  const sidebarThumb = bar.locator('.scrollbar-thumb');
  const face = node => {
    const style = getComputedStyle(node, '::before');
    return {hit:node.offsetWidth, paint:style.width, left:style.left, color:style.backgroundColor};
  };
  const dark = await page.locator('html').getAttribute('data-theme') === 'dark';
  const resting = {hit:8, paint:'6px', left:'2px', color:dark ? 'rgb(132, 145, 163)' : 'rgb(187, 194, 205)'};
  await page.mouse.move(0,0);
  await expect(sidebarThumb).toHaveCSS('opacity',dark ? '0.45' : '0.7');
  expect(await sidebarThumb.evaluate(face)).toEqual(resting);
  await folders.hover();
  await expect(sidebarThumb).toHaveCSS('opacity','1');
  expect(await sidebarThumb.evaluate(face)).toEqual(resting);
  await sidebarThumb.hover();
  await expect.poll(() => sidebarThumb.evaluate(face)).toEqual({...resting,color:dark ? 'rgb(165, 176, 192)' : 'rgb(154, 163, 177)'});
  await drag(sidebarThumb,0,40);
  await expect.poll(() => folders.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
  expect(await rowBounds()).toEqual(full);
  await drag(grip,40,0);
  await expect.poll(rowBounds).toEqual({...full,width:full.width+40});
  await grip.dblclick();
  await page.setViewportSize({width:1440,height:900});
  await expect.poll(rowBounds).toEqual(full);
  await expect(bar).toHaveCount(0);
  const shortFolder = page.getByTestId('folder').filter({has:page.getByRole('treeitem', {name:'other.md',exact:true})});
  await shortFolder.getByRole('button', {name:'More actions',exact:true}).click();
  await page.getByRole('menuitem', {name:'Close folder',exact:true}).click();
  // With one folder, collapsing the tree must hide its overflow track too.
  await page.setViewportSize({width:1440,height:200});
  const toggleFolder = sidebar.locator('.sidebar-folder-toggle');
  await expect(bar).toHaveCount(1);
  await toggleFolder.click();
  await expect(bar).toHaveCount(0);
  await toggleFolder.click();
  await expect(bar).toHaveCount(1);
  await page.setViewportSize({width:1440,height:900});
  await expect(scrollbar).toBeVisible();
  // Exercise the actual library thumb and track rather than assigning scrollTop.
  const thumb = scrollbar.locator('.scrollbar-thumb');
  expect(await thumb.evaluate(face)).toMatchObject({hit:8, paint:'6px', left:'1px'});
  const thumbBox = await thumb.boundingBox();
  await page.mouse.move(thumbBox.x+thumbBox.width/2,thumbBox.y+thumbBox.height/2);
  await page.mouse.down();
  await page.mouse.move(thumbBox.x+thumbBox.width/2,thumbBox.y+thumbBox.height/2+160,{steps:8});
  await page.mouse.up();
  await expect.poll(() => viewport.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
  await viewport.evaluate(node => node.scrollTop=0);
  const trackBox = await scrollbar.boundingBox();
  await page.mouse.click(trackBox.x+trackBox.width/2,trackBox.y+trackBox.height-20);
  await expect.poll(() => viewport.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
  await viewport.evaluate(node => node.scrollTop=0);
  await page.evaluate(() => document.activeElement?.blur());
  const state = () => viewport.evaluate(node => ({top:node.scrollTop, end:node.scrollHeight-node.clientHeight,
    window:window.scrollY, right:node.getBoundingClientRect().right, width:innerWidth}));
  const chrome = () => page.locator('.app-titlebar, .sidebar, .app-header, .document-panel:not(.document-panel--overlay)').evaluateAll(nodes => nodes.map(node => {
    const {x,y,width,height} = node.getBoundingClientRect(); return {x,y,width,height};
  }));
  const before = await chrome();
  for (const key of ['PageDown', 'Space', 'End', 'PageUp', 'Shift+Space', 'Home']) {
    const previous = await state();
    await page.keyboard.press(key);
    const next = await state();
    expect(next.window, `${key} moved the window`).toBe(0);
    expect(next.right, 'Native scrollbar left the window edge').toBe(next.width);
    if (key === 'Home') expect(next.top).toBe(0);
    else if (key === 'End') expect(next.top).toBe(next.end);
    else if (key === 'PageUp' || key === 'Shift+Space') expect(next.top).toBeLessThan(previous.top);
    else expect(next.top).toBeGreaterThan(previous.top);
  }
  await page.mouse.move(900, 500);
  await page.mouse.wheel(0, 600);
  await page.waitForFunction(() => document.querySelector('.document-scroll[data-active="true"]').scrollTop > 0);
  expect(await chrome(), 'Scrolling moved shell chrome').toEqual(before);
  expect((await state()).window).toBe(0);

  // Native text selection must still auto-scroll the owning viewport at its bottom edge.
  // Keep this independent of Chromium's native DND cancellation/release handoff below.
  await viewport.evaluate(node => node.scrollTop = 0);
  await viewport.locator('.document-editor > p').first().click({position:{x:8,y:12}});
  await expect.poll(() => viewport.locator('.document-editor > p').first().evaluate(node => {
    const selection = getSelection();
    return selection?.isCollapsed && node.contains(selection.anchorNode);
  })).toBe(true);
  const selectionStart = await viewport.locator('.document-editor > p').first().boundingBox();
  await page.mouse.move(selectionStart.x+8, selectionStart.y+12);
  await page.mouse.down();
  try {
    await page.mouse.move(selectionStart.x+120,896,{steps:12});
    await page.mouse.move(selectionStart.x+121,896);
    await expect.poll(() => viewport.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
    await expect.poll(() => page.evaluate(() => getSelection().toString().length)).toBeGreaterThan(0);
    expect((await state()).window).toBe(0);
  } finally { await page.mouse.up(); }

  // A native drag near the window edge must scroll this document, with the shell stationary.
  await viewport.evaluate(node => node.scrollTop = 0);
  const paragraph = viewport.locator('.document-editor > p').first();
  await paragraph.hover();
  const handle = viewport.getByRole('button', {name:/^Move paragraph block/}).first();
  const box = await handle.boundingBox();
  await page.mouse.move(box.x + box.width/2, box.y + box.height/2);
  await page.mouse.down();
  try {
    await page.mouse.move(900, 896, {steps:10});
    await page.mouse.move(901, 896);
    await expect(viewport.getByTestId('block-drag-source')).toBeVisible();
    await page.waitForFunction(() => document.querySelector('.document-scroll[data-active="true"]').scrollTop > 0);
    expect((await state()).window).toBe(0);
    expect(await chrome()).toEqual(before);
    await page.keyboard.press('Escape');
  } finally { await page.mouse.up(); }

  // Typing reuses the gutter geometry while no block moves (#1801). After a keystroke and a wrap
  // above it, a block scrolled in from off screen still gets its handle beside it.
  await viewport.evaluate(node => node.scrollTop = 0);
  const engine = viewport.locator('.document-editor');
  const originalText = await engine.evaluate(node => node.editor.state.doc.textContent);
  await viewport.locator('.document-editor > p').first().click({position:{x:8,y:12}});
  await page.keyboard.press('Home');
  await page.keyboard.type('x');
  await page.keyboard.insertText(' Wrapping moves every later block.'.repeat(6));
  const lastParagraph = viewport.locator('.document-editor > p').last();
  const lastIndex = await engine.evaluate(node => {
    let index = -1;
    node.editor.state.doc.forEach((child, _offset, childIndex) => { if (child.type.name === 'paragraph') index = childIndex; });
    return index;
  });
  await lastParagraph.scrollIntoViewIfNeeded();
  await lastParagraph.hover({position:{x:8,y:4}});
  const lastHandle = viewport.getByRole('button', {name:`Move paragraph block ${lastIndex + 1}`, exact:true});
  await expect(lastHandle).toBeVisible();
  const lastBox = await lastParagraph.boundingBox();
  const lastHandleBox = await lastHandle.boundingBox();
  const handleCentre = lastHandleBox.y + lastHandleBox.height / 2;
  expect(handleCentre, 'Handle must sit beside its scrolled-in block').toBeGreaterThanOrEqual(lastBox.y);
  expect(handleCentre, 'Handle must sit beside its scrolled-in block').toBeLessThanOrEqual(lastBox.y + lastBox.height);
  for (let undo = 0; undo < 4 && await engine.evaluate(node => node.editor.state.doc.textContent) !== originalText; undo++) {
    await page.keyboard.press('ControlOrMeta+z');
  }
  expect(await engine.evaluate(node => node.editor.state.doc.textContent)).toBe(originalText);

  // Source uses the same owning viewport and native keys, without involving the editor engine.
  await page.getByTestId('view-source').click();
  const source = viewport.getByTestId('source-view');
  await source.evaluate(node => { node.tabIndex = -1; node.focus({preventScroll:true}); });
  await viewport.evaluate(node => node.scrollTop = 0);
  await page.keyboard.press('PageDown');
  await page.waitForFunction(() => document.querySelector('.document-scroll[data-active="true"]').scrollTop > 0);
  expect((await state()).window).toBe(0);
  await page.getByTestId('view-visual').click();

  await page.emulateMedia({media:'print'});
  try {
    const print = await viewport.evaluate(node => {
      const last = node.querySelector('.document-editor > :last-child');
      return {position:getComputedStyle(node).position, overflow:getComputedStyle(node).overflowY,
        height:node.clientHeight, total:node.scrollHeight, last:last.getBoundingClientRect().bottom,
        bottom:node.getBoundingClientRect().bottom, top:node.scrollTop, pageHeight:document.documentElement.scrollHeight,
        activityBar:getComputedStyle(document.querySelector('.activity-bar')).display, documentTop:node.getBoundingClientRect().top};
    });
    expect(print.position).toBe('static');
    expect(print.overflow).toBe('visible');
    expect(print.last).toBeLessThanOrEqual(print.bottom);
    expect(print.last).toBeLessThanOrEqual(print.pageHeight);
    expect(print.top).toBe(0);
    // The Activity bar is screen chrome: printing neither shows it nor pushes the document below it.
    expect(print.activityBar).toBe('none');
    expect(print.documentTop).toBe(0);
  } finally { await page.emulateMedia({media:'screen'}); }
  // The #694 follow-up requires the native scrollbar below chrome, while the title-strip
  // boundary reaches the window edge. Capture these same measured states for manual review.
  await openPath(page, [root, 'tmp', 'quiet-document', 'quiet-document.md'].join(sep));
  // Match the Before navigation state after the functional checks used their long fixture.
  await page.getByRole('button', {name:'Close outline.md', exact:true}).click();
  const outlineFolder = page.getByTestId('folder').filter({has:page.getByRole('treeitem', {name:'outline.md', exact:true})});
  await outlineFolder.getByRole('button', {name:'More actions', exact:true}).click();
  await page.getByRole('menuitem', {name:'Close folder', exact:true}).click();
  const captures = [], geometry = [];
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => localStorage.setItem('litzio.theme', theme), theme);
    await page.reload();
    await expect(page.getByTestId('status')).toHaveAttribute('data-operation', 'ready');
    for (const width of [1440, 640]) {
      await page.setViewportSize({width, height:900});
      await waitForExplorerLayout(page);
      if (width === 640) await page.getByTestId('document-panel').waitFor({state:'hidden'});
      for (const sidebar of ['open', 'closed']) {
        const expand = page.getByRole('button', {name:'Expand Explorer', exact:true});
        if ((sidebar === 'open') === await expand.isVisible()) {
          await page.getByRole('button', {name:sidebar === 'open' ? 'Expand Explorer' : 'Collapse Explorer', exact:true}).click();
        }
        for (const panel of ['closed', 'open']) {
          const toggle = page.getByRole('button', {name:'Outline', exact:true});
          if ((await toggle.getAttribute('aria-pressed') === 'true') !== (panel === 'open')) await toggle.click();
          await page.evaluate(async () => {
            await document.fonts.ready;
            await Promise.all([...document.querySelectorAll('.document img[src]')].map(img => img.decode()));
            document.activeElement?.blur();
          });
          await page.mouse.move(0, 0);
          for (const position of ['top', 'scrolled']) {
            await viewport.evaluate(async (node, position) => {
              node.scrollTop = position === 'top' ? 0 : 420;
              await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            }, position);
            const measured = await viewport.evaluate(node => {
              const box = node.getBoundingClientRect();
              const header = document.querySelector('.app-header').getBoundingClientRect();
              const title = document.querySelector('.app-titlebar');
              const titleBox = title.getBoundingClientRect();
              return {top:box.top, bottom:box.bottom, right:box.right, headerBottom:header.bottom,
                titleRight:titleBox.right, titleBorder:parseFloat(getComputedStyle(title).borderBottomWidth),
                rootScroll:window.scrollY, rootHeight:document.documentElement.scrollHeight,
                width:innerWidth, height:innerHeight, scrollbar:node.offsetWidth-node.clientWidth};
            });
            expect(measured.top, 'Scrollbar must start below tabs/messages').toBe(measured.headerBottom);
            expect(measured.bottom).toBe(measured.height);
            expect(measured.right).toBe(measured.width);
            expect(measured.titleRight, 'Title-strip boundary must reach the window controls edge').toBe(measured.width);
            expect(measured.titleBorder).toBeGreaterThan(0);
            expect(measured.rootScroll).toBe(0);
            expect(measured.rootHeight).toBeLessThanOrEqual(measured.height);
            const name = `after-${theme}-${width}-${sidebar}-${panel}-${position}`;
            const path = `tmp/document-scroll-capture/${name}.png`;
            if (screenshots) { await page.screenshot({path}); captures.push(path); }
            geometry.push({name, ...measured});
          }
        }
      }
    }
  }
  return {keyboard:true, wheel:true, dragAutoScroll:true, source:true, print:true, captures, geometry,
    userAgent:await page.evaluate(() => navigator.userAgent)};
}
