// Real independent sessions, explicit per-file Save/Reload, and optional visual/memory review.
async (page, { openPath, reloadDocument, activeDocument, expect, removeTabFixture, screenshots = false }) => {
  const check = (value, message) => { if (!value) throw new Error(message); };
  const origin = page.url().split('/').slice(0, 3).join('/');
  const loaded = await (await page.request.get(`${origin}/api/document`, { headers: { Connection: "close" } })).json();
  const sep = loaded.path.includes('\\') ? '\\' : '/';
  const root = loaded.path.split(sep).slice(0, -4).join(sep);
  const file = name => [root, 'tmp', 'document-tabs', name].join(sep);
  const a = file('technical-1.md'), b = file('technical-2.md');
  const editor = () => activeDocument(page).locator('.document-editor');
  const ready = () => page.locator('[data-testid="document-start"], [data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
  const read = async path => (await page.request.get(`${origin}/api/document?path=${encodeURIComponent(path)}`, { headers: { Connection: "close" } })).json();
  const activate = async name => {
    await page.getByRole('tab', {name:new RegExp(`^${name.replaceAll('.', '\\.')}(, Unsaved changes)?$`)}).click();
    await page.waitForFunction(name => document.querySelector('[data-testid="current-file"]')?.textContent === name, name);
    await expect(page).toHaveTitle(`${name} — Litzio`);
  };
  await page.getByRole('button',{name:'Close technical-document.md',exact:true}).click();
  await openPath(page, a);
  await editor().evaluate(n => {
    window.tabEditorA = n.editor;
    n.editor.commands.insertContentAt(1, 'A independent ');
    n.editor.commands.setTextSelection({from:3,to:10});
  });
  const equation = () => activeDocument(page).locator('[data-block="equation"]');
  await equation().hover();
  await equation().getByRole('button',{name:'Equation properties',exact:true}).click();
  await page.locator('[data-block="equation"][data-editing="true"]').getByTestId('equation-edit-source').click();
  await page.getByTestId('equation-latex').fill('A property draft');
  // Preserve an engine selection independently of the property input's DOM focus.
  await editor().evaluate(n => n.editor.commands.setTextSelection({from:3,to:10}));
  await page.evaluate(() => document.querySelector('.document-scroll[data-active="true"]').scrollTo(0, 420));
  const beforeA = await editor().evaluate(n => ({json:JSON.stringify(n.editor.getJSON()), selection:n.editor.state.selection.toJSON(), y:document.querySelector('.document-scroll[data-active="true"]').scrollTop}));
  await openPath(page, b);
  check(!await page.getByTestId('equation-editor').count(), 'A hidden Equation form is still mounted');
  await editor().evaluate(n => {
    window.tabEditorB = n.editor;
    n.editor.commands.insertContentAt(1, 'B independent ');
    n.editor.commands.setTextSelection({from:2,to:5});
  });
  await equation().hover(); await equation().getByRole('button',{name:'Equation properties',exact:true}).click();
  await page.locator('[data-block="equation"][data-editing="true"]').getByTestId('equation-edit-source').click();
  await page.getByTestId('equation-latex').fill('B property draft');
  await editor().evaluate(n => n.editor.commands.setTextSelection({from:2,to:5}));
  await page.evaluate(() => document.querySelector('.document-scroll[data-active="true"]').scrollTo(0, 180));
  const beforeB = await editor().evaluate(n => ({json:JSON.stringify(n.editor.getJSON()), selection:n.editor.state.selection.toJSON(), y:document.querySelector('.document-scroll[data-active="true"]').scrollTop}));
  let switchRequests = 0;
  const countRequest = request => { if (/\/api\/document/.test(request.url())) switchRequests++; };
  page.on('request', countRequest);
  await activate('technical-1.md');
  const afterA = await editor().evaluate(n => ({same:n.editor === window.tabEditorA, json:JSON.stringify(n.editor.getJSON()), selection:n.editor.state.selection.toJSON(), y:document.querySelector('.document-scroll[data-active="true"]').scrollTop}));
  check(afterA.same && afterA.json === beforeA.json && JSON.stringify(afterA.selection) === JSON.stringify(beforeA.selection) && Math.abs(afterA.y-beforeA.y)<2, `A did not retain its state: ${JSON.stringify({beforeA,afterA})}`);
  check(await page.getByTestId('equation-latex').inputValue() === 'A property draft', 'A draft was replaced');
  check(await page.getByRole('tab',{name:'technical-1.md, Unsaved changes',exact:true}).evaluate(n => n === document.activeElement), 'Reactivated properties stole tab focus');
  await activate('technical-2.md');
  const afterB = await editor().evaluate(n => ({same:n.editor === window.tabEditorB, json:JSON.stringify(n.editor.getJSON()), selection:n.editor.state.selection.toJSON(), y:document.querySelector('.document-scroll[data-active="true"]').scrollTop}));
  check(afterB.same && afterB.json === beforeB.json && JSON.stringify(afterB.selection) === JSON.stringify(beforeB.selection) && Math.abs(afterB.y-beforeB.y)<2, 'B did not retain its own state');
  check(await page.getByTestId('equation-latex').inputValue() === 'B property draft', 'B draft was replaced');
  check(switchRequests === 0, 'Tab switching requested document serialization or loading');
  page.off('request', countRequest);
  await page.getByTestId('equation-cancel').click();
  await editor().focus(); await page.keyboard.press('Control+z');
  check(!(await editor().innerText()).includes('B independent'), 'B undo did not use its own history');
  await page.keyboard.press('Control+Shift+z');
  await activate('technical-1.md');
  check((await editor().innerText()).includes('A independent'), 'B undo affected A');
  await page.getByTestId('equation-cancel').click();
  await editor().focus(); await page.keyboard.press('Control+z');
  check(!(await editor().innerText()).includes('A independent'), 'A undo history was lost');
  await page.keyboard.press('Control+Shift+z');

  const closeA = page.getByRole('button',{name:'Close technical-1.md',exact:true});
  const dialog = page.getByRole('dialog',{name:'Save changes to “technical-1.md”?',exact:true});
  const anchor = await closeA.evaluate(n=>({x:n.closest('.document-tab').getBoundingClientRect().left,
    bottom:n.closest('.document-tab-row').getBoundingClientRect().bottom}));
  await closeA.dblclick();
  await expect(dialog).toBeVisible();
  await expect.poll(async()=>Math.abs((await dialog.boundingBox()).x-anchor.x)).toBeLessThan(1);
  const box = await dialog.boundingBox();
  check(box.y>anchor.bottom && box.y<anchor.bottom+16, 'Confirmation must open just below the closed tab');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(closeA).toBeVisible();
  await expect(editor()).toContainText('A independent');
  // An exact already-normalized path keeps the existing instance and edits.
  await openPath(page, b); await activate('technical-1.md');
  check(await page.getByRole('tablist', {name:'Documents', exact:true}).getByRole('tab').count() === 2, 'Reopening B made a duplicate tab');
  check(await editor().evaluate(n => n.editor === window.tabEditorA), 'Reopening replaced the existing editor');
  await page.getByRole('button',{name:'Source',exact:true}).click();
  await page.getByTestId('source-view').waitFor();
  await activate('technical-2.md');
  check(await editor().isVisible(), 'B inherited A Source view');
  await activate('technical-1.md');
  check(await activeDocument(page).getByTestId('source-view').isVisible(), 'A lost its Source view');
  await page.getByRole('button',{name:'Edit',exact:true}).click();
  for (const [name, path, own, other] of [['technical-1.md',a,'A independent','B independent'], ['technical-2.md',b,'B independent','A independent']]) {
    await activate(name);
    await page.getByTestId('save').click();
    await page.getByText('Saved',{exact:true}).filter({visible:true}).waitFor();
    const disk = await read(path);
    check(disk.source.includes(own) && !disk.source.includes(other), `${name} saved another tab's content`);
    await reloadDocument(page); await ready();
    check((await editor().innerText()).includes(own) && !(await editor().innerText()).includes(other), `${name} Reload lost or mixed saved content`);
  }
  // Arrow/Home/End navigation is scoped to the document tablist; Delete closes its tab.
  const tabA = page.getByRole('tab',{name:'technical-1.md',exact:true});
  await tabA.focus(); await page.keyboard.press('End');
  check(await page.getByRole('tab',{name:'technical-2.md',exact:true}).getAttribute('aria-selected') === 'true', 'End did not activate the last tab');
  await page.keyboard.press('Home');
  check(await tabA.getAttribute('aria-selected') === 'true', 'Home did not activate the first tab');
  // Document tabs keep the flat accent marker independently of Visual/Source segments.
  await page.mouse.move(0,0);
  const tabFaces = await page.locator('.document-tabs').evaluate(row => {
    const probe = document.createElement('span'); row.append(probe);
    const resolve = (property,value) => { probe.style.setProperty(property,value); return getComputedStyle(probe).getPropertyValue(property); };
    const tokens = {track:resolve('background-color','var(--id-color-surface)'),hover:resolve('background-color','var(--id-color-surface-hover)'),
      text:resolve('color','var(--id-color-text)'),muted:resolve('color','var(--id-color-text-muted)'),
      marker:resolve('box-shadow','inset 0 calc(-1 * var(--size-current-marker)) var(--id-color-interaction)'),
      height:resolve('height','var(--layout-document-tab-height)'),close:resolve('height','var(--size-control-compact)')}; probe.remove();
    const rgb = color => color.match(/[\d.]+/g).slice(0,3).map(Number);
    const lum = color => rgb(color).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
    const ratio = (a,b) => { const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); };
    return {tokens,track:getComputedStyle(row).backgroundColor,tabs:[...row.querySelectorAll('.document-tab')].map(n=>{
      const c=getComputedStyle(n),marker=c.boxShadow.match(/^(rgba?\([^)]+\))/)?.[1];
      return {markerContrasts:marker?[tokens.track,tokens.hover].map(bg=>ratio(marker,bg)):[],selected:n.dataset.selected,background:c.backgroundColor,color:c.color,shadow:c.boxShadow,height:n.getBoundingClientRect().height,
        close:n.querySelector('.document-tab-close').getBoundingClientRect().height};
    })};
  });
  check(tabFaces.tabs.filter(t=>t.selected==='true').every(t=>t.markerContrasts.length===2&&t.markerContrasts.every(r=>r>=3)), `Current marker needs 3:1 against rest and hover surfaces ${JSON.stringify(tabFaces)}`);
  check(tabFaces.track === tabFaces.tokens.track && tabFaces.tabs.every(t => t.background === 'rgba(0, 0, 0, 0)' && (t.selected === 'true'
    ? t.color === tabFaces.tokens.text && t.shadow === tabFaces.tokens.marker
    : t.color === tabFaces.tokens.muted && t.shadow === 'none')), `Document tabs need a flat current marker / muted inactive labels ${JSON.stringify(tabFaces)}`);
  check(tabFaces.tabs.every(t => t.height === parseFloat(tabFaces.tokens.height) && t.close === parseFloat(tabFaces.tokens.close)), 'Tab or close height differs from its token');

  for (const width of [1440,640]) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    check(await page.locator('.document-tab[data-selected="true"]').evaluate(n=>{const r=n.getBoundingClientRect(),row=n.parentElement.getBoundingClientRect();return r.left>=row.left&&r.right<=row.right;}), 'Resizing hid the active tab behind fixed actions');
    await tabA.focus();
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowLeft');
    const row = page.locator('.document-tabs');
    const fixedBefore = await page.getByTestId('save').boundingBox();
    const overflow = await row.evaluate(n=>{n.scrollLeft=n.scrollWidth;return n.scrollWidth>n.clientWidth;});
    const fixedAfter = await page.getByTestId('save').boundingBox();
    check(JSON.stringify(fixedBefore) === JSON.stringify(fixedAfter), 'Scrolling tabs moved the active document actions');
    if(width===640)check(overflow, 'Narrow tablist did not own its horizontal overflow');
    if (width === 640) {
      // Start with a different active tab so selection cannot pass without activation.
      await activate('technical-2.md');
      const selected = page.locator('.document-tab[data-selected="true"]');
      await expect(selected).toHaveAttribute('title', b);
      const trigger = page.getByRole('button', {name:/^Hidden tabs:/});
      await trigger.focus();
      await expect(trigger).toBeFocused();
      await page.keyboard.press('Enter');
      const menu = page.getByRole('menu');
      const choice = menu.getByRole('menuitem', {name:'technical-1.md', exact:true});
      await expect(choice).toHaveAttribute('title', a);
      // Base UI owns menu navigation; exercise Litzio's selection/reveal callback.
      await choice.click();
      await expect(menu).toBeHidden();
      await expect(selected).toHaveAttribute('title', a);
      await expect.poll(() => selected.evaluate(n => {
        const r=n.getBoundingClientRect(), bounds=n.parentElement.getBoundingClientRect();
        return r.left >= bounds.left - 1 && r.right <= bounds.right + 1;
      }), {message:'Choosing a hidden tab did not reveal it'}).toBe(true);
    }

    await tabA.focus();
    const current = page.locator('.document-tab[data-selected="true"]');
    await current.hover();
    const hover = await current.evaluate(n => {
      const probe=document.createElement('span');n.append(probe);probe.style.background='var(--id-color-surface-hover)';
      const expected=getComputedStyle(probe).backgroundColor;probe.remove();
      return {background:getComputedStyle(n).backgroundColor,expected,shadow:getComputedStyle(n).boxShadow};
    });
    check(hover.background === hover.expected && hover.shadow === tabFaces.tokens.marker, 'Hover removed the flat current marker');
    for (const control of [tabA,current.locator('.document-tab-close')]) {
      await control.focus();
      const geometry = await control.evaluate(n => {
        const tab=n.parentElement,row=tab.parentElement,r=n.getBoundingClientRect(),t=tab.getBoundingClientRect(),list=row.getBoundingClientRect();
        const probe=document.createElement('span');tab.append(probe);probe.style.boxShadow='var(--focus-ring-inset)';
        const focus=getComputedStyle(probe).boxShadow;probe.style.width='var(--size-icon-slot)';probe.style.flexShrink='0';const expectedIcon=parseFloat(getComputedStyle(probe).width);probe.remove();
        const icon=n.querySelector('svg')?.getBoundingClientRect();
        return {height:r.height,tabHeight:t.height,inside:r.top>=list.top&&r.bottom<=list.bottom&&r.left>=list.left&&r.right<=list.right,
          shadow:getComputedStyle(n).boxShadow,focus,icon:icon?{width:icon.width,height:icon.height}:null,
          expectedIcon};
      });
      check(geometry.inside && geometry.shadow === geometry.focus && (geometry.icon
        ? geometry.height === parseFloat(tabFaces.tokens.close) && geometry.icon.width === geometry.expectedIcon && geometry.icon.height === geometry.expectedIcon
        : geometry.height === geometry.tabHeight), `Tab activation/close target or focus ring clipped at ${width}px: ${JSON.stringify(geometry)}`);
    }
  }
  await page.setViewportSize({width:1440,height:900});

  // External deletion must not make a retained session depend on another Host GET.
  await editor().evaluate(n => {
    window.tabEditorA = n.editor;
    n.editor.commands.insertContentAt(1, 'Retained after disk removal ');
    n.editor.commands.setTextSelection({from:2,to:8});
  });
  await page.setViewportSize({width:640,height:900});
  const hiddenTab = page.getByRole('tab',{name:/^technical-1.md,/});
  await hiddenTab.focus();
  await expect(page.getByRole('button', {name:/^Hidden tabs:/})).toBeVisible();
  await expect(hiddenTab).toBeInViewport({ratio:1});
  const {listLeft, scrollLeft} = await hiddenTab.evaluate(node => {
    const list = node.closest('.document-tabs');
    list.scrollLeft = list.scrollWidth;
    return {listLeft:list.getBoundingClientRect().left, scrollLeft:list.scrollLeft};
  });
  check((await hiddenTab.boundingBox()).x < listLeft, 'Expected a clipped tab');
  const screens = page.waitForResponse(response => response.url().endsWith('/api/plugin-screens')
    && response.ok() && response.request().postDataJSON()?.action === 'screens');
  await page.evaluate(() => window.dispatchEvent(new Event('plugins-changed')));
  await (await screens).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await hiddenTab.evaluate(node => node.closest('.document-tabs').scrollLeft),
    'Refreshing plugin screens moved the tab list').toBe(scrollLeft);
  await page.keyboard.press('Delete');
  await expect(dialog).toBeVisible();
  await expect.poll(async()=>Math.abs((await dialog.boundingBox()).x-listLeft)).toBeLessThan(1);
  await page.mouse.click(20,500);
  await expect(dialog).toBeHidden();
  await page.setViewportSize({width:1440,height:900});
  const beforeRemoval = await editor().evaluate(n => ({json:JSON.stringify(n.editor.getJSON()), selection:n.editor.state.selection.toJSON()}));
  await activate('technical-2.md');
  // This case exercises activation from a stale listing. Hold real listing responses so
  // automatic refresh cannot remove the deleted target before the pointer reaches it.
  // Start a refresh before deletion to supersede any listing already in flight.
  let releaseListings, listingArrived;
  const listingGate = new Promise(resolve => { releaseListings = resolve; });
  const listingStarted = new Promise(resolve => { listingArrived = resolve; });
  const listingResponses = [];
  const holdListing = route => {
    const response = deliverListing(route);
    listingResponses.push(response);
    return response;
  };
  const deliverListing = async route => {
    const response = await route.fetch({ headers: { ...route.request().headers(), Connection: "close" } });
    listingArrived();
    await listingGate;
    await route.fulfill({response});
  };
  await page.route('**/api/folder?*', holdListing);
  try {
    await page.getByTestId('folder').getByRole('button',{name:'More actions',exact:true}).click();
    await page.getByRole('menuitem',{name:'Refresh',exact:true}).click();
    await listingStarted;
    removeTabFixture();
    check((await page.request.get(`${origin}/api/document?path=${encodeURIComponent(a)}`, { headers: { Connection: "close" } })).status() === 400, 'The scratch file was not removed on disk');
    switchRequests = 0;
    page.on('request', countRequest);
    // The retained row opens the existing session even though the Host file is gone.
    await page.getByTestId('folder').getByRole('treeitem',{name:'technical-1.md',exact:true}).click();
    await page.waitForFunction(path => document.querySelector('[data-testid="current-file"]')?.getAttribute('title') === path, a);
    check(switchRequests === 0, 'An exact open path performed a Host request');
    check(await page.getByRole('tablist', {name:'Documents', exact:true}).getByRole('tab').count() === 2 && !await page.getByTestId('error').count(), 'Activating a missing open file added a tab or an error');
    const retained = await editor().evaluate(n => ({same:n.editor === window.tabEditorA,json:JSON.stringify(n.editor.getJSON()),selection:n.editor.state.selection.toJSON()}));
    check(retained.same && retained.json === beforeRemoval.json && JSON.stringify(retained.selection) === JSON.stringify(beforeRemoval.selection), 'Missing-file activation replaced the retained session');
    await editor().focus(); await page.keyboard.press('Control+z');
    check(!(await editor().innerText()).includes('Retained after disk removal'), 'Missing-file activation lost undo history');
  } finally {
    page.off('request', countRequest);
    releaseListings();
    await Promise.all(listingResponses);
    await page.unroute('**/api/folder?*', holdListing);
  }
  // Resume real listings and require the deleted row to disappear, while the tab survives.
  await page.getByTestId('folder').getByRole('button',{name:'More actions',exact:true}).click();
  await page.getByRole('menuitem',{name:'Refresh',exact:true}).click();
  await expect(page.getByTestId('folder').getByRole('treeitem',{name:'technical-1.md',exact:true})).toHaveCount(0);
  check(await page.getByRole('tab',{name:'technical-1.md',exact:true}).getAttribute('aria-selected') === 'true', 'Listing refresh closed the retained tab');

  // Same-name labels and narrow overflow are observable product contracts.
  await openPath(page, file(['alpha','guide.md'].join(sep)));
  await openPath(page, file(['beta','guide.md'].join(sep)));
  check(await page.getByRole('tab',{name:'guide.md — alpha',exact:true}).count() === 1 &&
    await page.getByRole('tab',{name:'guide.md — beta',exact:true}).count() === 1, 'Same-name files are ambiguous');
  await page.setViewportSize({width:640,height:900});
  const narrow = await page.evaluate(() => {
    const row = document.querySelector('[role="tablist"]');
    const save = document.querySelector('[data-testid="save"]').getBoundingClientRect();
    const overflow = [...document.querySelectorAll('body *')].flatMap(element => {
      const rect = element.getBoundingClientRect();
      if (!rect.width || rect.right <= innerWidth && rect.left >= 0) return [];
      const css = getComputedStyle(element);
      if (css.visibility === 'hidden') return [];
      let clipping = element.parentElement;
      while (clipping && getComputedStyle(clipping).overflowX === 'visible') clipping = clipping.parentElement;
      // Offscreen tabs are expected inside their scroll container; report page overflow.
      if (clipping) return [];
      return [{tag:element.tagName,classes:element.getAttribute('class'),role:element.getAttribute('role'),text:element.textContent?.slice(0,160),
        left:rect.left,right:rect.right,width:rect.width,minWidth:css.minWidth,maxWidth:css.maxWidth,position:css.position,
        overflowX:css.overflowX,whiteSpace:css.whiteSpace,parent:element.parentElement?.getAttribute('class')}];
    });
    const panel = document.querySelector('.document-panel');
    return {page:document.documentElement.scrollWidth, width:innerWidth, scrolls:row.scrollWidth>row.clientWidth, saveLeft:save.left,saveRight:save.right,
      panel:panel ? {classes:panel.className,display:getComputedStyle(panel).display} : null,overflow};
  });
  check(narrow.page <= narrow.width && narrow.scrolls && narrow.saveLeft>=0 && narrow.saveRight<=narrow.width, `Tabs push Save or the page sideways: ${JSON.stringify(narrow)}`);
  await page.setViewportSize({width:1440,height:900});

  if (screenshots) {
    // Manual review only: captures and rough heap/switch timings do not impose performance gates.
    for (const width of [1440,640]) {
      await page.setViewportSize({width,height:900});
      const shot = async state => {
        await page.evaluate(async () => { await document.fonts.ready; document.querySelector('.document-scroll[data-active="true"]').scrollTo(0,0); document.activeElement?.blur(); });
        await page.mouse.move(0,0);
        await page.screenshot({path:`tmp/document-tabs-visual/after-${width}-${state}.png`});
      };
      await activate('technical-1.md'); await shot('several');
      await page.getByRole('tab',{name:'guide.md — beta',exact:true}).click(); await shot('same-name');
      await editor().evaluate(n => n.editor.commands.insertContentAt(1,'Visual review dirty '));
      await page.getByTestId('status').filter({hasText:'Unsaved changes'}).waitFor(); await shot('dirty');
      await page.getByRole('button',{name:'Close guide.md — beta',exact:true}).click();
      await page.getByRole('dialog',{name:'Save changes to “guide.md”?',exact:true}).waitFor(); await shot('close-dialog');
      await page.getByRole('button',{name:'Cancel',exact:true}).click();
      await page.getByRole('dialog').waitFor({state:'detached'});
      await editor().evaluate(n => n.editor.commands.undo());
    }
    await page.setViewportSize({width:1440,height:900});
    // Close the two extra same-name tabs and B to measure one, then eight identical technical documents.
    for (const name of ['guide.md — alpha','guide.md','technical-2.md']) await page.getByRole('button',{name:`Close ${name}`,exact:true}).click();
    await page.evaluate(() => { delete window.tabEditorA; delete window.tabEditorB; });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const heap = async () => {
      await cdp.send('HeapProfiler.collectGarbage');
      const {metrics} = await cdp.send('Performance.getMetrics');
      return Math.round(metrics.find(m => m.name === 'JSHeapUsedSize').value / 1024 / 1024 * 100) / 100;
    };
    try {
      const oneMiB = await heap();
      for (let i=2;i<=8;i++) { await openPath(page,file(`technical-${i}.md`)); }
      const eightMiB = await heap();
      const latency = await page.evaluate(async () => {
        const tabs = [...document.querySelectorAll('[role="tab"]')];
        const timings = [];
        for (let turn=0;turn<24;turn++) {
          const start=performance.now(); tabs[turn%tabs.length].click();
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          timings.push(performance.now()-start);
        }
        return timings.sort((a,b)=>a-b);
      });
      const measurement = {oneMiB,eightMiB,deltaMiB:Math.round((eightMiB-oneMiB)*100)/100,
        switchMedianMs:Math.round((latency[11]+latency[12])/2*10)/10,switchP95Ms:Math.round(latency[22]*10)/10,
        documents:8,samples:24,viewport:'1440x900',note:'Vite development build, post-GC JS heap, click through two animation frames; excludes native DOM/image memory'};
      await page.evaluate(value => { window.documentTabsMeasurement=value; },measurement);
    } finally { await cdp.detach(); }
  }
  return {independentState:true, retainedDrafts:true, undo:true, sourceView:true, saveReload:true, accessibleSwitching:true, missingFileActivation:true,
    narrow, measurement: screenshots ? await page.evaluate(() => window.documentTabsMeasurement) : undefined};
}
