// pnpm browser:test heading-folding [--screenshots]
async (page, { closeSettingsDialog, openPath, expect, screenshots }) => {
  const origin = page.url().split("/").slice(0, 3).join("/");
  const initial = await (await page.request.get(origin + "/api/document", { headers: { Connection: "close" } })).json();
  const sep = initial.path.includes('\\') ? '\\' : '/';
  const root = initial.path.split(sep).slice(0, -4).join(sep);
  const file = [root, 'tmp', 'heading-folding', 'sections.md'].join(sep);
  const configure = async (theme, language = 'en') => {
    await page.getByRole('button', { name: /^(Settings|설정)$/ }).click();
    await page.getByTestId('ui-language').selectOption(language);
    await page.getByTestId('theme').selectOption(theme);
    await closeSettingsDialog(page);
    await page.evaluate(() => document.fonts.ready);
  };
  const shot = async name => {
    if (screenshots) await page.screenshot({
      path: `tmp/heading-folding-captures/${name}.png`,
      mask: [page.locator('.document-path, .sidebar-folder-name, .document-start-folder-path')],
      maskColor: await page.locator('body').evaluate(el => getComputedStyle(el).getPropertyValue('--id-color-surface').trim()),
    });
  };
  await page.setViewportSize({ width: 1440, height: 900 });
  await configure('light');
  await openPath(page, file);
  const panel = page.locator('[data-document-tab][data-active=true]');
  await page.getByTestId('view-visual').click();
  const editor = panel.locator('.document-editor');
  const heading = editor.getByRole('heading', { name: 'Converter notes' });
  const body = editor.getByText('The converter regulates voltage.');
  const nested = editor.getByText('The current sensor reports a fault.');
  const outline = page.getByTestId('outline');
  const foldedItem = outline.getByRole('button', { name: /Converter notes/ }).getByTitle('Section folded');
  const outlineToggle = page.getByRole('button', { name: 'Outline', exact: true });
  if (!(await outline.isVisible())) await outlineToggle.click();
  const fold = panel.getByRole('button', { name: 'Fold section', exact: true }).first();
  const expand = panel.getByRole('button', { name: 'Expand section', exact: true }).first();

  await heading.click();
  for (const [headingAction, paragraphAction] of [
    [/^Insert block after heading block/, /^Insert block after paragraph block/],
    [/^Move heading block/, /^Move paragraph block/],
  ]) {
    const headingBox = await panel.getByRole('button', { name: headingAction }).first().boundingBox();
    const paragraphBox = await panel.getByRole('button', { name: paragraphAction }).first().boundingBox();
    expect(headingBox.x).toBe(paragraphBox.x);
    expect(headingBox.width).toBe(paragraphBox.width);
  }
  await shot('before-1440-light');
  await fold.click();
  await expect(body).toBeHidden();
  await expect(nested).toBeHidden();
  await expect(foldedItem).toBeVisible();
  await shot('folded-1440-light');

  await heading.click();
  await page.keyboard.press('ArrowDown');
  await expect(body).toBeVisible();
  await expect(foldedItem).toHaveCount(0);
  await fold.click();
  await page.keyboard.press('Control+f');
  const find = page.getByTestId('document-find-input');
  await find.fill('current sensor');
  await expect(nested).toBeVisible();
  await page.keyboard.press('Escape');

  await fold.click();
  await heading.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Delete');
  await expect(body).toBeVisible();
  await expect(body).toHaveText('The converter regulates voltage.');

  await fold.click();
  await heading.click();
  await page.keyboard.press('Control+a');
  await expect(nested).toBeHidden();
  await page.keyboard.press('Control+a');
  await expect(nested).toBeVisible();
  const selected = await editor.evaluate(el => el.ownerDocument.getSelection().toString());
  expect(selected).toContain('The current sensor reports a fault.');
  await page.keyboard.press('Delete');
  await expect(nested).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(nested).toBeVisible();

  await heading.click();
  await expect.poll(() => editor.evaluate(el => el.editor.state.selection.$head.parent.textContent)).toBe('Converter notes');
  await page.keyboard.press('Control+Alt+l');
  await expect(expand).toBeVisible();
  const tab = page.getByRole('tab', { name: 'sections.md', exact: true });
  await tab.press('Delete');
  await expect(tab).toHaveCount(0);
  await openPath(page, file);
  await expect(body).toBeHidden();
  await page.getByTestId('view-read').click();
  await expect(body).toBeHidden();
  await heading.click();
  await page.keyboard.press('End');
  await expect.poll(() => editor.evaluate(el => {
    const { $head } = el.editor.state.selection;
    return $head.parent.textContent === 'Converter notes' && $head.parentOffset === $head.parent.content.size;
  })).toBe(true);
  await page.keyboard.press('ArrowDown');
  await expect(body).toBeVisible();
  await expect.poll(() => editor.evaluate(el => el.editor.state.selection.$head.parent.textContent)).toBe('The converter regulates voltage.');
  await fold.click();
  await expand.click();
  await expect(body).toBeVisible();
  await fold.click();
  await expect(body).toBeHidden();
  await page.getByTestId('view-visual').click();
  await expect(body).toBeHidden();
  const run = async name => {
    await page.getByRole('button', { name: 'Find documents and commands', exact: true }).click();
    await page.getByRole('combobox').fill('> ' + name);
    await page.getByRole('option', { name, exact: true }).click();
  };
  await run('Expand all sections');
  await expect(nested).toBeVisible();
  // Reopen through the start card with the saved heading inside a folded parent.
  await nested.click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Saved.');
  await page.getByTestId('save').click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('litzio.recentDocuments.v1'))[0].section))
    .toBe(JSON.stringify([2, 'Current limit']));
  await heading.click();
  await fold.click();
  await expect(nested).toBeHidden();
  await tab.press('Delete');
  await page.getByRole('tab', { name: 'technical-document.md', exact: true }).press('Delete');
  const start = page.getByTestId('document-start');
  await expect(start.getByText('sections.md', { exact: true })).toHaveCount(1);
  await start.getByRole('button', { name: 'Continue from Current limit' }).press('Enter');
  await expect(editor).toBeFocused();
  await expect(tab).toBeVisible();
  await expect(nested).toBeVisible();
  expect(await editor.evaluate(el => [el.editor.state.selection.$head.parent.textContent, el.editor.can().undo()]))
    .toEqual(['Current limit', false]);
  await run('Fold all sections');
  await expect(nested).toBeHidden();
  await expect(editor.getByText('Confirm the output voltage.')).toBeHidden();
  if (screenshots) {
    await configure('dark');
    await expect(foldedItem).toBeVisible();
    await shot('folded-1440-dark');
    await page.setViewportSize({ width: 640, height: 900 });
    await configure('dark', 'ko');
    const narrowExpand = panel.getByRole('button', { name: '절 펼치기' }).first();
    await expect(narrowExpand).toBeVisible();
    await shot('folded-640-dark-ko');
    await narrowExpand.click();
    await expect(body).toBeVisible();
  }
  return { selectionExpanded: selected.includes('current sensor') };
}
