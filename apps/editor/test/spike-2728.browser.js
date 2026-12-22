// Spike #2728 only (not for main): captures and counted presses for the New/Save location drafts.
// Synthetic Host page /spike-2728. pnpm browser:test spike-2728
async (page, { expect }) => {
  const origin = page.url().split('/').slice(0, 3).join('/');
  const out = 'tmp/spike-2728';
  const shot = async name => { await page.mouse.move(1, 1); await page.waitForTimeout(250); await page.screenshot({ path: `${out}/${name}.png` }); };
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(origin + '/spike-2728');
  await page.evaluate(async () => {
    const { i18n } = await import('/src/i18n.ts');
    await i18n.changeLanguage('ko');
    const { applyTheme } = await import('/src/theme.ts');
    await applyTheme('light');
  });
  await page.getByRole('heading', { name: /#2728/ }).waitFor();
  const dialog = page.getByRole('dialog');
  const row = name => dialog.getByRole('option', { name, exact: true });
  const variant = async value => { await page.getByRole('group', { name: 'Variant' }).getByRole('button', { name: value, exact: true }).click(); };
  const theme = async value => page.evaluate(async value => { const { applyTheme } = await import('/src/theme.ts'); await applyTheme(value); }, value);
  const openCase = async name => { await page.getByRole('group', { name: 'Case' }).getByRole('button', { name, exact: true }).click(); await dialog.waitFor(); };
  const close = async () => { await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' }); };
  const nameField = () => dialog.getByTestId('new-file-name');
  const result = page.getByTestId('spike-result');
  const counts = [];

  // 1. 1920×1080: current / A first / B first / B expanded (New document).
  await variant('Current'); await openCase('New document'); await shot('1920-current-new'); await close();
  await variant('A'); await openCase('New document'); await row('설계').waitFor();
  await expect(nameField()).toBeFocused(); await shot('1920-a-new'); await close();
  await variant('B'); await openCase('New document'); await expect(nameField()).toBeFocused(); await shot('1920-b-new');
  await dialog.getByTestId('new-file-directory').click(); await row('설계').waitFor(); await shot('1920-b-new-expanded'); await close();

  // Counted presses. Clicks are counted as performed; a double-click counts as two.
  const PROJECT = 'D:\\업무\\프로젝트-가';
  const measure = async (label, steps, expected) => {
    let clicks = 0;
    const click = async locator => { await locator.click(); clicks += 1; };
    const dbl = async locator => { await locator.dblclick(); clicks += 2; };
    await result.evaluate(node => { node.textContent = ''; });
    await steps({ click, dbl });
    await expect(result).toHaveText(expected);
    counts.push(`${label}: clicks ${clicks}`);
  };
  for (const value of ['Current', 'A', 'B']) {
    await variant(value);
    await measure(`${value} same location`, async () => {
      await openCase('New document'); await nameField().fill('메모'); await page.keyboard.press('Enter');
    }, PROJECT + '\\메모.md');
    await measure(`${value} three levels down`, async ({ click, dbl }) => {
      await openCase('New document'); await nameField().fill('메모');
      if (value === 'Current') {
        await click(dialog.getByRole('button', { name: '선택…', exact: true }));
        const picker = page.getByRole('dialog', { name: '폴더 선택', exact: true });
        await dbl(picker.getByRole('option', { name: '설계', exact: true }));
        await dbl(picker.getByRole('option', { name: '회로', exact: true }));
        await click(picker.getByRole('option', { name: '시험', exact: true }));
        await click(picker.getByTestId('folder-open'));
        await picker.waitFor({ state: 'detached' });
        await click(page.getByRole('dialog', { name: '새 문서' }).getByRole('button', { name: '만들기', exact: true }));
      } else {
        if (value === 'B') await click(dialog.getByTestId('new-file-directory'));
        await dbl(row('설계')); await dbl(row('회로')); await click(row('시험'));
        await click(dialog.getByRole('button', { name: '만들기', exact: true }));
      }
    }, PROJECT + '\\설계\\회로\\시험\\메모.md');
  }

  // 2. 1440: inside a subfolder, a name that already exists (A and B), light and dark.
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const value of ['A', 'B']) {
    await variant(value);
    for (const mode of ['light', 'dark']) {
      await theme(mode);
      await openCase('New document');
      if (value === 'B') await dialog.getByTestId('new-file-directory').click();
      await row('설계').dblclick(); await row('회로').dblclick(); await row('시험').waitFor();
      // Selecting a file puts its name in the name field; the target stays the listed folder.
      await row('회로-개요.md').click(); await expect(nameField()).toHaveValue('회로-개요.md');
      await expect(dialog.locator('.new-location-target')).toHaveText('위치회로');
      await nameField().fill('회로-개요'); await page.keyboard.press('Enter');
      await expect(page.getByRole('alert')).toBeVisible();
      await shot(`1440-${value.toLowerCase()}-conflict-${mode}`); await close();
    }
  }
  await theme('light');
  // The rule: one click on a folder makes it the location shown beside the buttons.
  await variant('A'); await openCase('New document');
  await row('설계').dblclick(); await row('회로').dblclick(); await row('시험').click(); await nameField().fill('메모');
  await expect(dialog.locator('.new-location-target')).toHaveText('위치시험');
  await shot('1440-a-folder-selected'); await close();

  // 3. 1440: Save as, plugin new file and same-folder Save as.
  for (const value of ['A', 'B']) {
    await variant(value);
    const expand = async () => { if (value === 'B') { await dialog.getByTestId('new-file-directory').click(); } await row('회로').waitFor(); };
    await openCase('Save as'); await expand(); await shot(`1440-${value.toLowerCase()}-save-as`); await close();
    await openCase('Plugin new file');
    if (value === 'B') await dialog.getByTestId('new-file-directory').click();
    await row('시험').waitFor(); await shot(`1440-${value.toLowerCase()}-plugin`); await close();
    await openCase('Save as (same folder)');
    if (value === 'A') await row('회로').waitFor();
    await shot(`1440-${value.toLowerCase()}-save-as-fixed`); await close();
  }

  // 4. 640: A and B expanded, Korean dark.
  await page.setViewportSize({ width: 640, height: 800 });
  await theme('dark');
  for (const value of ['A', 'B']) {
    await variant(value); await openCase('New document');
    if (value === 'B') await dialog.getByTestId('new-file-directory').click();
    await row('설계').waitFor(); await shot(`640-${value.toLowerCase()}-dark`); await close();
  }
  await theme('light');
  await variant('Current');
  // Counted while pressing above; a mismatch prints the observed list.
  expect(counts).toEqual(['Current same location: clicks 0', 'Current three levels down: clicks 8', 'A same location: clicks 0', 'A three levels down: clicks 6', 'B same location: clicks 0', 'B three levels down: clicks 7']);
}
