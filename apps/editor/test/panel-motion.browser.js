// The side panels slide with the document (#2803). The other shell scenarios run with reduced motion, where a toggle
// is immediate; this one asks for motion. Slides are slowed and scrubbed through their own clock, never waited out.
async (page, { brand, expect, openPath, activeDocument }) => {
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.setViewportSize({width:1440, height:900});
  // Counts every slide from the first render on.
  await page.addInitScript(() => {
    window.__slides = 0;
    new MutationObserver(records => { for (const {target, oldValue} of records) if (oldValue === null && target.dataset.panelMotion !== undefined) window.__slides++; })
      .observe(document, {attributes:true, attributeOldValue:true, subtree:true, attributeFilter:['data-panel-motion']});
  });
  const ready = () => page.locator('[data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
  await page.reload();
  await ready();
  const current = await page.getByTestId('current-file').getAttribute('title'), separator = current.includes('\\') ? '\\' : '/';
  const second = [...current.split(separator).slice(0, -4), 'tmp', 'quiet-document', 'quiet-document.md'].join(separator);
  const bar = page.getByTestId('activity-bar'), sidebar = page.getByTestId('sidebar');
  const outline = page.getByTestId('document-panel'), assistant = page.getByTestId('assistant-panel');
  const explorerItem = bar.locator('[data-activity-id="explorer"]'), assistantItem = bar.locator('[data-activity-id="assistant"]');
  const outlineToggle = page.getByRole('button', {name:'Outline', exact:true}).first();
  const titleAssistant = page.locator('.title-actions').getByRole('button', {name:'Assistant', exact:true});
  const slides = () => page.evaluate(() => window.__slides);
  const slow = on => page.evaluate(on => on ? document.documentElement.style.setProperty('--duration-panel', '60000ms') : document.documentElement.style.removeProperty('--duration-panel'), on);
  /** Holds every running slide at `progress` of its time and reads where things are drawn. */
  const at = progress => page.evaluate(progress => {
    const moving = document.getAnimations().filter(animation => animation.effect.target?.dataset?.panelMoving !== undefined);
    for (const animation of moving) { animation.pause(); animation.currentTime = progress * animation.effect.getTiming().duration; }
    const left = selector => [...document.querySelectorAll(selector)].find(element => element.getClientRects().length)?.getBoundingClientRect().left;
    return { moving: moving.length, sidebar: left('.sidebar'), outline: left('.document-panel'), assistant: left('.assistant-panel'),
      page: left('.document-scroll[data-active=true] .document-column'), tabs: left('.document-tabs'), actions: left('.top-bar-actions'), scrollbar: left('.document-scroll-frame:not([hidden]) .document-scrollbar'),
      overflow: document.documentElement.scrollWidth - innerWidth, scrolled: document.documentElement.scrollLeft };
  }, progress);
  /** Ends the slides; nothing of them may stay behind. */
  const settle = async () => {
    await page.evaluate(() => { for (const animation of document.getAnimations()) if (animation.effect.target?.dataset?.panelMoving !== undefined) animation.finish(); });
    await expect(page.locator('[data-panel-motion], [data-panel-moving], [data-panel-closing]')).toHaveCount(0);
    expect(await page.evaluate(() => [...document.querySelectorAll('.app-shell, .app-shell > *, .document-scroll-slide, .document-scroll, .shell-tab, .document-tabs, .top-bar-actions')]
      .filter(element => { const style = getComputedStyle(element); return style.transform !== 'none' || style.willChange !== 'auto' || style.clipPath !== 'none'; }).map(element => element.className))).toEqual([]);
    return at(0);
  };
  const near = (value, expected) => expect(Math.abs(value - expected), `${value} ≈ ${expected}`).toBeLessThanOrEqual(1);

  /** The shell widths as an element inside the shown document receives them (#2806). */
  const inherited = () => activeDocument(page).locator('.document-editor p').first().evaluate(element => {
    const style = getComputedStyle(element);
    return ['--shell-sidebar', '--shell-panel', '--sidebar-resize-max', '--sidebar-docked-bar', '--sidebar-effective-width',
      '--document-panel-effective-width', '--split-width', '--split-left', '--split-left-panel', '--split-right-start'].map(name => name + ':' + style.getPropertyValue(name));
  });

  // Starting and restoring the window moves nothing.
  expect(await slides()).toBe(0);

  // Closing: the layout, the ARIA state and focus are final at once, and the panel and the page leave together.
  await slow(true);
  await page.getByRole('button', {name:'Wide document', exact:true}).click();
  await expect(page.locator('.app-shell--wide')).toBeVisible();
  const paragraph = activeDocument(page).locator('.document-editor p').filter({hasText:'The current reference is calculated'});
  await paragraph.click();
  await page.keyboard.press('End');
  const editor = activeDocument(page).locator('.document-editor');
  const position = () => editor.evaluate(node => JSON.stringify({selection:node.editor.state.selection.toJSON(), top:node.closest('.document-scroll').scrollTop}));
  const kept = await position();
  const open = await at(0), widths = await inherited();
  await explorerItem.click();
  await expect(explorerItem).toHaveAttribute('aria-expanded', 'false');
  let start = await at(0), middle = await at(0.3);
  near(start.sidebar, open.sidebar); near(start.page, open.page); near(start.tabs, open.tabs);
  expect(middle.sidebar).toBeLessThan(start.sidebar - 20);
  // A page as wide as its area travels exactly as far as the panel; the tab row does so at any width.
  near(middle.page - start.page, middle.sidebar - start.sidebar);
  near(middle.tabs - start.tabs, middle.sidebar - start.sidebar);
  near(middle.actions, open.actions); near(middle.scrollbar, open.scrollbar);
  expect(middle).toMatchObject({overflow:0, scrolled:0});
  // The page moved, yet nothing inside it inherits a changed width: that would restyle every element of the document.
  expect(await inherited()).toEqual(widths);
  // It slides behind the Activity bar, and what still shows of it takes neither the pointer nor the focus.
  await expect(sidebar).toHaveAttribute('inert', '');
  const place = await page.evaluate(() => {
    const panel = document.querySelector('.sidebar').getBoundingClientRect(), y = panel.top + 60;
    return {bar:!!document.elementFromPoint(40, y).closest('.activity-bar'), panel:!!document.elementFromPoint(panel.right - 10, y).closest('.sidebar'), x:panel.right - 10, y};
  });
  expect(place).toMatchObject({bar:true, panel:false});
  await page.mouse.click(place.x, place.y);
  expect(await page.evaluate(() => !!document.activeElement.closest('.sidebar'))).toBe(false);

  // Pressing again half-way turns around from there.
  await explorerItem.click();
  await expect(explorerItem).toHaveAttribute('aria-expanded', 'true');
  start = await at(0);
  near(start.sidebar, middle.sidebar); near(start.page, middle.page); near(start.tabs, middle.tabs);
  let end = await settle();
  near(end.sidebar, open.sidebar); near(end.page, open.page);
  expect(await position()).toBe(kept);

  // Typing goes on while the panel moves at its real speed.
  await slow(false);
  const count = await slides();
  await paragraph.click();
  await page.keyboard.press('End');
  await page.evaluate(() => document.querySelector('[data-activity-id="explorer"]').click());
  await page.keyboard.type(' typed while it slides 한글');
  await expect(paragraph).toContainText('typed while it slides 한글');
  await expect(page.locator('[data-panel-motion]')).toHaveCount(0);
  await expect(sidebar).toBeHidden();
  expect(await slides()).toBe(count + 1);
  await slow(true);

  // What measures the page keeps its place in the layout: no jump is left for the next measurement.
  const selectWord = () => paragraph.dblclick({position:{x:40, y:10}});
  await selectWord();
  const toolbar = page.getByTestId('selection-toolbar');
  await toolbar.waitFor();
  await page.evaluate(() => document.querySelector('[data-activity-id="explorer"]').click());
  await settle();
  const fitted = await toolbar.boundingBox();
  await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
  expect(await toolbar.boundingBox()).toEqual(fitted);
  await page.keyboard.press('Control+f');
  const find = page.getByTestId('document-find');
  await find.waitFor();
  const findPlace = await find.boundingBox();
  await explorerItem.click();
  await at(0.3);
  expect(await find.boundingBox()).toEqual(findPlace);
  await settle();
  expect(await find.boundingBox()).toEqual(findPlace);
  await explorerItem.click();
  await settle();
  await page.getByTestId('document-find-input').press('Escape');

  // The right panels leave and enter at the window edge, with the actions beside them.
  const right = await at(0);
  await outlineToggle.click();
  await expect(outline).toHaveAttribute('inert', '');
  start = await at(0); middle = await at(0.3);
  near(start.outline, right.outline); near(start.actions, right.actions);
  expect(middle.outline).toBeGreaterThan(start.outline + 20);
  near(middle.actions - start.actions, middle.outline - start.outline);
  near(middle.sidebar, right.sidebar);
  await outlineToggle.click();
  start = await at(0);
  near(start.outline, middle.outline); near(start.actions, middle.actions);
  near((await settle()).outline, right.outline);

  // Changing what an open side shows is not a slide: Explorer and the roster, Outline and the Assistant.
  let before = await slides();
  await assistantItem.click();
  await expect(page.getByTestId('assistant-roster')).toBeVisible();
  await explorerItem.click();
  await titleAssistant.click();
  await expect(assistant).toBeVisible();
  await expect(outline).toBeHidden();
  const draft = assistant.getByRole('textbox').first();
  await draft.fill('초안은 남는다');
  await assistant.getByRole('button', {name:'Close assistant', exact:true}).click();
  await expect(outline).toBeVisible();
  expect(await slides()).toBe(before);

  // The Assistant alone slides too and keeps its draft. Closed from the keyboard, it is gone at once.
  await outlineToggle.click();
  await settle();
  await titleAssistant.click();
  middle = await at(0.3);
  expect(middle.assistant).toBeGreaterThan(right.assistant ?? 1048);
  await settle();
  await expect(draft).toHaveValue('초안은 남는다');
  await assistant.getByRole('button', {name:'Close assistant', exact:true}).click();
  await expect(assistant).toHaveAttribute('inert', '');
  expect((await at(0.3)).assistant).toBeGreaterThan(1048);
  await settle();
  await titleAssistant.click();
  await settle();
  before = await slides();
  await draft.press('Escape');
  await expect(assistant).toBeHidden();
  expect(await slides()).toBe(before);
  await outlineToggle.click();
  await settle();

  // Two groups: a press keeps the left group's Outline until its release, and it still slides. It comes from under
  // that group, is seen only in its own place and never over the group's page.
  await page.setViewportSize({width:1920, height:900});
  await openPath(page, second);
  await page.getByRole('tab', {name:'quiet-document.md', exact:true}).click({button:'right'});
  await page.getByRole('menuitem', {name:'Open to the right', exact:true}).click();
  await expect(page.locator('.app-shell--split')).toBeVisible();
  await page.locator('.document-scroll[data-group-index="0"]:not([hidden]) .document-editor p').first().click();
  await expect(page.locator('.app-shell--split-left-panel')).toBeVisible();
  const docked = (await at(0)).outline, splitWidths = await inherited();
  await outlineToggle.click();
  start = await at(0); middle = await at(0.3);
  near(start.outline, docked);
  expect(await inherited()).toEqual(splitWidths);
  expect(middle.outline).toBeLessThan(docked - 20);
  expect(await page.evaluate(x => !!document.elementFromPoint(x - 6, 400).closest('.document-panel'), docked)).toBe(false);
  await settle();
  await outlineToggle.click();
  near((await settle()).outline, docked);
  await page.getByRole('tab', {name:'quiet-document.md', exact:true}).click({button:'right'});
  await page.getByRole('menuitem', {name:'Move to other group', exact:true}).click();
  await expect(page.locator('.app-shell--split')).toHaveCount(0);

  // The window's own changes stay immediate: its size, full screen and a dragged width.
  await page.setViewportSize({width:1440, height:900});
  before = await slides();
  await page.setViewportSize({width:1000, height:900});
  await expect(sidebar).toBeHidden();
  await page.setViewportSize({width:1440, height:900});
  await expect(sidebar).toBeVisible();
  await expect(outline).toBeVisible();
  await page.keyboard.press('F11');
  await expect(sidebar).toBeHidden();
  await page.keyboard.press('F11');
  await expect(sidebar).toBeVisible();
  const handle = await page.getByRole('separator', {name:'Explorer width', exact:true}).boundingBox();
  await page.mouse.move(handle.x + 4, 500);
  await page.mouse.down();
  await page.mouse.move(handle.x + 44, 500, {steps:4});
  await page.mouse.up();
  expect(await slides()).toBe(before);

  // Over the document in a narrow window only the panel moves.
  await page.setViewportSize({width:1000, height:900});
  await expect(sidebar).toBeHidden();
  const narrow = await at(0);
  await explorerItem.click();
  middle = await at(0.3);
  expect(middle.moving).toBe(1);
  near(middle.page, narrow.page); near(middle.tabs, narrow.tabs);
  await settle();
  await sidebar.getByRole('button').first().press('Escape');
  await expect(sidebar).toHaveAttribute('inert', '');
  middle = await at(0.3);
  expect(middle.moving).toBe(1);
  expect(middle.sidebar).toBeLessThan(72);
  // A new window size ends a slide on the way.
  await page.setViewportSize({width:1010, height:900});
  await expect(page.locator('[data-panel-motion]')).toHaveCount(0);

  // Reduced motion changes at once.
  await slow(false);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:1440, height:900});
  await expect(sidebar).toBeVisible();
  before = await slides();
  await explorerItem.click();
  await expect(sidebar).toBeHidden();
  await outlineToggle.click();
  await expect(outline).toBeHidden();
  expect(await slides()).toBe(before);
  // The next scenario shares this profile: hand back the standard page and the default Explorer width.
  await page.getByRole('button', {name:'Wide document', exact:true}).click();
  await expect(page.locator('.app-shell--wide')).toHaveCount(0);
  await page.evaluate(prefix => localStorage.removeItem(prefix + '.sidebarWidth'), brand.storagePrefix);
}
