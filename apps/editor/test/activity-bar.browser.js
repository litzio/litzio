// Activity bar overflow (#1817): items that do not fit move into More, whose searchable list runs any
// screen entry; plugin artwork is drawn in the bar's one color, an opaque picture keeps its named icon.
// Plugin screens and icons are synthetic responses. Shell toggling, keyboard order and overlay geometry
// stay in editor-shell, layout-rules and folder-navigation. Settings can hide the names (#1877).
async (page, { closeSettingsDialog, expect, screenshots }) => {
  const svg = body => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${body}</svg>`;
  const artwork = {
    1: svg('<circle cx="12" cy="12" r="10" fill="#2f7fd1"/>'),
    2: svg('<rect width="24" height="24" fill="#ffffff"/><rect x="4" y="4" width="16" height="16" fill="#2e9b6a"/>'),
  };
  const badges = {};
  const catalog = ['Requirements review', 'Quality check', 'Process analysis', 'Supply documents', 'Project status report', 'References',
    'Drawing list', 'Release check', 'Meeting notes', 'Schedule', 'Glossary', 'Change history'];
  const code = title => `export default function(React){return function Screen(){return React.createElement('p',null,${JSON.stringify(`${title} screen`)});}}`;
  await page.route('**/api/plugin-screens', route => route.fulfill({json:{badges,screens:catalog.map((title, i) => ({plugin:`sample.plugin-${i + 1}`, id:'main', entry:'screen.jsx', title,
    icon:i === 1 ? 'Table' : '', ...(artwork[i + 1] ? {iconDigest:`d${i + 1}`} : {}), primary:true, code:code(title), codeRevision:'1'})), receipt:{outcome:'success'}}}));
  await page.route('**/api/plugins/icon?*', route => {
    const body = artwork[Number(((/[?&]id=([^&]+)/.exec(route.request().url()) ?? [])[1] ?? '').split('-').pop())];
    return body ? route.fulfill({status:200, contentType:'image/svg+xml', body}) : route.fulfill({status:404, body:''});
  });
  try {
    await page.setViewportSize({width:1440, height:700});
    await page.reload();
    await page.locator('[data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
    const bar = page.getByTestId('activity-bar');
    const more = bar.getByRole('button', {name:'More', exact:true});
    await expect(more).toBeVisible();
    // Reorder visible entries without running either one. The catalog stays unchanged on reload.
    const names = [catalog[1], catalog[0], ...catalog.slice(2)];
    const entries = bar.locator('.activity-bar-screens > [data-activity-item]');
    const moveSecondUp = async (expected, capture) => {
      const theme = await page.locator('html').getAttribute('data-theme');
      const first = await entries.first().boundingBox();
      await entries.nth(1).hover();
      await page.mouse.down();
      await page.mouse.move(first.x + first.width / 2, first.y + 8, {steps:8});
      await expect(bar.locator('.editor-tab-drop-indicator')).toBeVisible();
      if (capture) await page.screenshot({path:`tmp/activity-order/${theme}-drag.png`});
      await page.mouse.up();
      await expect(entries).toHaveText(expected);
      await expect(bar.locator('.editor-tab-drop-indicator')).toHaveCount(0);
      for (const name of catalog.slice(0, 2)) await expect(page.getByRole('tab', {name, exact:true})).toHaveCount(0);
      await page.mouse.move(720, 400);
      if (capture) await page.screenshot({path:`tmp/activity-order/${theme}-drop.png`});
    };
    await expect(entries).toHaveText(catalog);
    await moveSecondUp(names, screenshots);
    if (screenshots) {
      await moveSecondUp(catalog, false);
      const toggle = bar.locator('[data-activity-id=theme]');
      const initial = await page.locator('html').getAttribute('data-theme');
      await toggle.click();
      await expect(page.locator('html')).not.toHaveAttribute('data-theme', initial);
      await moveSecondUp(names, true);
      await toggle.click();
    }
    await page.reload();
    await page.locator('[data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
    await expect(entries).toHaveText(names);
    await expect(more).toBeVisible();
    // Shown entries end before More, which stays above the bottom group; the rest are neither visible nor reachable.
    const layout = await bar.evaluate(node => {
      const box = element => element.getBoundingClientRect();
      const shown = [...node.querySelectorAll('.activity-bar-screens > [data-activity-item]:not([data-overflow])')];
      const hidden = [...node.querySelectorAll('.activity-bar-screens > [data-activity-item][data-overflow]')];
      const moreBox = box(node.querySelector('[data-activity-more]')), bottom = box(node.querySelector('.activity-bar-preferences'));
      return {shown:shown.length, hidden:hidden.length, beforeMore:shown.every(item => box(item).bottom <= moreBox.top),
        aboveBottom:moreBox.bottom <= bottom.top, hiddenInert:hidden.every(item => item.inert && getComputedStyle(item).visibility === 'hidden'),
        labelsClamped:[...node.querySelectorAll('.activity-bar-label')].every(label => label.scrollWidth <= label.clientWidth + 1 && label.getBoundingClientRect().height <= 2 * parseFloat(getComputedStyle(label).lineHeight) + 0.5)};
    });
    expect(layout).toMatchObject({beforeMore:true, aboveBottom:true, hiddenInert:true, labelsClamped:true});
    expect(layout.shown + layout.hidden).toBe(names.length);
    expect(layout.hidden).toBeGreaterThan(0);
    // Keyboard order skips hidden entries: More follows the last shown entry. Workflows follows the separator.
    const assistant = bar.locator('[data-activity-id="assistant"]');
    const plugins = bar.getByRole('button', {name:'Plugins', exact:true});
    const workflows = bar.getByRole('button', {name:'Workflows', exact:true});
    await expect(bar.locator('.activity-bar-group:has([data-activity-id=assistant])').getByRole('button')).toHaveText(['Explorer', 'Assistant', 'Plugins']);
    await bar.getByRole('button', {name:/^(Collapse|Expand) Explorer$/}).focus();
    await page.keyboard.press('ArrowDown');
    await expect(assistant).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(plugins).toBeFocused();
    await expect(plugins).toHaveAttribute('tabindex', '0');
    await expect(plugins).toHaveAttribute('aria-controls', 'sidebar-plugins');
    await page.keyboard.press('ArrowDown');
    await expect(workflows).toBeFocused();
    await expect(workflows).toHaveAttribute('tabindex', '0');
    for (const name of names.slice(0, layout.shown)) {
      await page.keyboard.press('ArrowDown');
      await expect(bar.getByRole('button', {name, exact:true})).toBeFocused();
    }
    await expect(more).not.toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(more).toBeFocused();
    // One color in the bar: artwork becomes a tinted shape; an opaque picture keeps its named icon.
    const icons = await bar.evaluate(node => {
      const icon = id => node.querySelector(`[data-activity-id="${id}"] .activity-bar-icon > *`);
      const tinted = icon('screen-sample.plugin-1'), opaque = icon('screen-sample.plugin-2');
      return {tinted:tinted?.classList.contains('plugin-icon--mono') && getComputedStyle(tinted).backgroundColor === getComputedStyle(tinted.closest('button')).color,
        opaque:opaque?.tagName.toLowerCase() === 'svg' && opaque.classList.contains('lucide-table')};
    });
    expect(icons).toEqual({tinted:true, opaque:true});
    // More lists every screen entry, filters by name, and Enter runs the first match then closes.
    await page.keyboard.press('Enter');
    const search = page.getByRole('textbox', {name:'Search screens', exact:true});
    await expect(search).toBeFocused();
    const list = page.locator('.activity-more-list');
    await expect(list.getByRole('button')).toHaveText(names);
    await search.fill('glossary');
    await expect(list.getByRole('button')).toHaveText(['Glossary']);
    await search.fill('nothing like this');
    await expect(list).toContainText('No matching screens');
    await search.fill('change');
    await page.keyboard.press('Enter');
    await expect(search).toHaveCount(0);
    await expect(page.getByTestId('view-workspace').filter({visible:true})).toContainText('Change history screen');
    // The running entry is marked current in the list; choosing a row runs it and closes the list.
    await more.click();
    await expect(list.getByRole('button', {name:'Change history', exact:true})).toHaveAttribute('aria-current', 'page');
    await list.getByRole('button', {name:names[0], exact:true}).click();
    await expect(list).toHaveCount(0);
    await expect(page.getByRole('tab', {name:names[0], exact:true})).toHaveAttribute('aria-selected', 'true');
    await expect(bar.getByRole('button', {name:names[0], exact:true})).toHaveAttribute('aria-current', 'page');
    // Tabs draw plugin icons the same way: artwork follows the tab's text color, selected or not.
    const tabIcon = title => page.getByRole('tab', {name:title, exact:true}).evaluate(node => {
      const icon = node.querySelector(':scope > :is(svg, .plugin-icon)');
      return {selected:node.getAttribute('aria-selected') === 'true', named:icon?.matches('svg.lucide-table') ?? false,
        tinted:!!icon?.matches('.plugin-icon') && getComputedStyle(icon).maskImage.startsWith('url(') && getComputedStyle(icon).backgroundColor === getComputedStyle(node).color};
    });
    await bar.getByRole('button', {name:catalog[0], exact:true}).click();
    await expect.poll(() => tabIcon(catalog[0])).toEqual({selected:true, named:false, tinted:true});
    await expect.poll(() => tabIcon(catalog[1])).toEqual({selected:false, named:true, tinted:false});
    await page.getByRole('tab', {name:catalog[1], exact:true}).click();
    await expect.poll(() => tabIcon(catalog[0])).toEqual({selected:false, named:false, tinted:true});
    // Escape closes the list and returns focus to More.
    await more.click();
    await expect(search).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
    // A window lower than More itself still reaches it: the bar scrolls, and keyboard focus brings all of More into view.
    for (const height of [220, 210]) {
      await page.setViewportSize({width:640, height});
      await expect(bar.locator('.activity-bar-screens > [data-activity-item]:not([data-overflow])')).toHaveCount(0);
      await assistant.focus();
      await page.keyboard.press('ArrowDown');
      await expect(plugins).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(workflows).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(more).toBeFocused();
      const reach = await more.evaluate(node => {
        const item = node.getBoundingClientRect(), group = node.closest('.activity-bar').getBoundingClientRect();
        return {top:item.top >= group.top - 0.5, bottom:item.bottom <= group.bottom + 0.5, hit:node.contains(document.elementFromPoint(item.x + item.width / 2, item.y + item.height / 2))};
      });
      expect(reach, `More is whole and on top at 640x${height}`).toEqual({top:true, bottom:true, hit:true});
    }
    // The two built-in rows and twelve fixture screens all fit at this height.
    await page.setViewportSize({width:1440, height:1280});
    await expect(more).toHaveCount(0);
    await expect(bar.getByRole('button', {name:'Change history', exact:true})).toBeVisible();
    // Names hidden in Settings: a narrower icon-only bar keeps accessible names, shows each name as a
    // tooltip on hover and keyboard focus, fits more entries before More at once, and survives reload.
    await page.setViewportSize({width:1440, height:700});
    const barState = () => bar.evaluate(node => {
      const box = node.getBoundingClientRect(), icon = node.querySelector('[data-activity-id="explorer"] .activity-bar-icon').getBoundingClientRect();
      return {width:box.width, labels:[...node.querySelectorAll('.activity-bar-label')].filter(label => label.getClientRects().length).length,
        hidden:node.querySelectorAll('.activity-bar-screens > [data-activity-item][data-overflow]').length, iconOffset:Math.abs(icon.x + icon.width / 2 - (box.x + box.width / 2))};
    });
    const chooseLabels = async choice => {
      await bar.getByRole('button', {name:'Settings', exact:true}).click();
      await page.getByTestId('activity-labels').selectOption(choice);
      await closeSettingsDialog(page);
      await page.getByTestId('settings-dialog').waitFor({state:'detached'});
    };
    await expect(more).toBeVisible();
    const named = await barState();
    await chooseLabels('hidden');
    await expect.poll(barState).toMatchObject({width:48, labels:0});
    // Measured again without a window resize: shorter items fit more entries in the same height.
    const iconOnly = await barState();
    expect(iconOnly.hidden).toBeLessThan(named.hidden);
    expect(iconOnly.iconOffset).toBeLessThanOrEqual(0.5);
    const firstScreen = bar.getByRole('button', {name:names[0], exact:true});
    const tooltip = page.locator('[data-slot="tooltip-content"][data-open]');
    await firstScreen.hover();
    await expect(tooltip).toHaveText(names[0]);
    await page.mouse.move(720, 400);
    await expect(tooltip).toHaveCount(0);
    await assistant.focus();
    await page.keyboard.press('ArrowDown');
    await expect(plugins).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(workflows).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(firstScreen).toBeFocused();
    await expect(tooltip).toHaveText(names[0]);
    await page.reload();
    await page.locator('[data-testid="status"][data-operation="ready"]').waitFor({state:'attached'});
    await expect.poll(barState).toMatchObject({width:48, labels:0, hidden:iconOnly.hidden});
    await page.setViewportSize({width:640, height:400});
    await expect(bar.locator('[data-activity-id="service"]')).toBeInViewport({ratio:1});
    await page.setViewportSize({width:1440, height:700});
    await chooseLabels('shown');
    await expect.poll(barState).toEqual(named);
    Object.assign(badges, {
      'sample.plugin-1': {count:3}, 'sample.plugin-2': {count:100, tone:'warning'}, 'sample.plugin-3': {},
      'sample.plugin-10': {tone:'warning'}, 'sample.plugin-11': {tone:'error'}, 'sample.plugin-12': {count:8},
    });
    await page.evaluate(() => window.dispatchEvent(new Event('plugins-changed')));
    await expect(entries.first()).toHaveAccessibleName(names[0] + ' · 99+ · Warning');
    await expect(entries.first().locator('.activity-badge[data-tone=warning]')).toHaveText('99+');
    await expect(entries.nth(1).locator('.activity-badge')).toHaveText('3');
    await expect(entries.nth(2)).toHaveAccessibleName(names[2] + ' · Has notifications');
    await expect(entries.nth(2).locator('.activity-badge[data-tone=info]:empty')).toHaveCSS('width', '8px');
    const folded = bar.getByRole('button', {name:'More · Error', exact:true});
    await expect(folded.locator('.activity-badge[data-tone=error]:empty')).toBeVisible();
    await folded.click();
    await expect(list.getByRole('button', {name:'Glossary · Error'}).locator('.activity-badge:empty')).toBeVisible();
    await expect(list.getByRole('button', {name:'Change history · 8'}).locator('.activity-badge')).toHaveText('8');
    await page.keyboard.press('Escape');
    // Each view must keep the shell's docked width, including across the default-width breakpoint.
    const sidebar = page.getByTestId("sidebar");
    for (const [width, expected] of [[1440, 240], [1520, 320]]) {
      await page.setViewportSize({ width, height: 900 });
      for (const view of ["plugins", "assistant", "explorer"]) {
        await bar.locator('[data-activity-id="' + view + '"]').click();
        await expect(sidebar).toHaveAttribute("data-view", view);
        await expect(sidebar).toHaveCSS("width", expected + "px");
      }
    }
  } finally {
    await page.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.endsWith('.activityLabels') || key.endsWith('.activityOrder')) localStorage.removeItem(key); document.documentElement.dataset.activityLabels = 'shown'; });
    await page.unroute('**/api/plugin-screens');
    await page.unroute('**/api/plugins/icon?*');
    await page.setViewportSize({width:1440, height:1000});
  }
}
