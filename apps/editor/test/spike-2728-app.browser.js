// Spike #2728 only (not for main): the development switch in the real app with the real Host listing.
// No screenshots and no file is created. pnpm browser:test spike-2728-app
async (page, { expect }) => {
  await page.unrouteAll();
  const origin = page.url().split('/').slice(0, 3).join('/');
  const loaded = await (await page.request.get(`${origin}/api/document`, { headers: { Connection: 'close' } })).json();
  const sep = loaded.path.includes('\\') ? '\\' : '/';
  const root = loaded.path.split(sep).slice(0, -4).join(sep);
  const folder = [root, 'apps', 'editor', 'document'].join(sep);
  await page.route(/\/api\/document$/, route => route.request().method() === 'GET' ? route.fulfill({ json: { start: true } }) : route.continue());
  for (const variant of ['a', 'b']) {
    await page.evaluate(value => localStorage.setItem('litzio.dev.newLocation', value), variant);
    await page.reload();
    await page.getByTestId('document-start').getByRole('button', { name: 'New document…', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'New document', exact: true });
    await expect(dialog.getByTestId('new-file-name')).toBeFocused();
    if (variant === 'b') await dialog.getByTestId('new-file-directory').click();
    // With no opened folder the list starts empty; type a real Host folder in the address.
    await dialog.getByRole('button', { name: 'Edit path', exact: true }).click();
    await dialog.getByTestId('folder-path').fill(folder + sep);
    await page.keyboard.press('Enter');
    await expect(dialog.locator('.folder-picker-option[data-file]').first()).toBeVisible();
    await expect(dialog.locator('.new-location-target')).toHaveText('Locationdocument');
    await dialog.getByTestId('new-file-name').fill('spike-check');
    await expect(dialog.getByRole('button', { name: 'Create', exact: true })).toBeEnabled();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
  }
  await page.evaluate(() => localStorage.removeItem('litzio.dev.newLocation'));
  await page.unrouteAll();
}
