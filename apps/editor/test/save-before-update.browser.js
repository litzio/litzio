// Restart to update from the title strip and from Settings: asked first while the Assistant works, then with unsaved
// tabs, which are saved in tab order from the confirmation before the restart.
// The Desktop bridge is a stand-in that asks the Editor's real restart check. The installer itself is
// tested in apps/desktop.
// pnpm browser:test save-before-update
async (page, { expect, brand, assistantFixture, openPath, clickAndWaitForPageClose, screenshots = false }) => {
  page.setDefaultTimeout(15000);
  const protocolVersion = await page.evaluate(async () => (await import('/shared/daemon-version.ts')).DAEMON_PROTOCOL);
  const context = page.context();
  const health = route => route.fulfill({json:{protocolVersion, productVersion:'0.2.0'}});
  await context.route('**/daemon/health', health);
  // The detached window needs the same bridge address as the main window.
  const bridge = await context.addInitScript(() => {
    let restartCheck;
    window.__installs = [];
    window.litzioDesktop = {
      reportPendingWork() {}, onReopen() {}, setTheme: async () => false, setWindowBackground: async () => {},
      hostConnection: async () => ({url:location.origin, instanceId:'fixture-instance', productVersion:'0.2.0', desktopVersion:'0.2.0'}),
      daemonInfo: async () => ({state:'running', url:'http://127.0.0.1:25887', launcher:'desktop', productVersion:'0.2.0', protocolVersion:'1', pid:1,
        startedAt:'2026-11-04T00:00:00Z', daemonHome:'daemon-home', executable:'litzio', roots:[], nonLoopback:false}),
      checkDaemon: async () => {}, cliIntegration: async () => ({status:'off'}), launchAtLogin: async () => 'off',
      info: async () => ({version:'0.2.0', channel:'beta', updatesSupported:true, update:{phase:'downloaded', version:'0.3.0', prerelease:false}}),
      onUpdateState: () => () => {},
      onRestartCheck: check => { restartCheck = check; return () => { restartCheck = undefined; }; },
      installUpdate: async () => { const answer = restartCheck(); window.__installs.push(answer.ok); return answer; },
    };
  });
  let child;
  try {
    // Settings shows the account that runs the Host.
    await page.route('**/api/host-capabilities', async route => {
      const response = await route.fetch();
      const body = await response.json();
      await route.fulfill({response, json:{...body, identity:{runAs:'Fixture account'}}});
    });
    const screenCode = `export default function(React){return function Screen({ui,setUnsaved,pickPath}) {
      const [value,setValue] = React.useState('');
      const [dirty,setDirty] = React.useState(false);
      const save = async () => {
        window.__screenSaves = (window.__screenSaves ?? 0) + 1;
        if (window.__screenMode === 'fail') throw new Error('Measurement could not be saved.');
        if (window.__screenMode === 'edited') return true;
        if (!await pickPath({kind:'newFile',extension:'.csv',title:'Save measurement',defaultName:'measurement'})) return false;
        setDirty(false);
        return true;
      };
      // An effect reports the clean state only after the save has resolved.
      React.useEffect(() => { setUnsaved(dirty, window.__screenMode === 'none' ? undefined : {save}); });
      return React.createElement(ui.ScreenLayout,null,React.createElement('label',null,'Measurement name',
        React.createElement(ui.Input,{value,onChange:event=>{setValue(event.target.value);setDirty(true);}})));
    }}`;
    await page.route('**/api/plugin-screens', route => route.fulfill({json:{screens:[{plugin:'fixture.code',id:'main',entry:'screen.jsx',
      title:'Measurements',icon:'ChartColumn',primary:true,code:screenCode,codeRevision:'1'}],receipt:{outcome:'success'}}}));
    let activity = {status:'inProgress', summary:'Reading the report'};
    let listed = false, reads = 0, listGate;
    await page.route('**/api/assistant/conversations', async route => {
      if (route.request().method() !== 'GET') return route.continue();
      reads++;
      await listGate;
      await route.fulfill({json:listed ? [{id:'fixture-conversation', provider:'codex', title:'Monthly report', folders:[], createdAt:1, updatedAt:1, activity}] : []});
    });
    await page.setViewportSize({width:1440, height:1000});
    await page.reload();
    await openPath(page, assistantFixture.document.replace(/([\\/])assistant[\\/]document\.md$/, '$1save-before-update$1report.md'));

    const settings = page.getByTestId('activity-bar').locator('[data-activity-id="settings"]');
    const dialog = page.getByTestId('settings-dialog');
    const restart = dialog.getByRole('button', {name:'Restart to update', exact:true});
    const review = page.getByTestId('save-before-update');
    const rows = review.getByRole('listitem');
    const saveAll = review.getByRole('button', {name:'Save all and update', exact:true});
    const askToUpdate = async () => {
      await settings.click();
      await dialog.getByRole('button', {name:'Updates', exact:true}).click();
      await restart.click();
      await review.waitFor();
    };
    const leaveReview = async button => {
      await review.getByRole('button', {name:button, exact:true}).click();
      await review.waitFor({state:'detached'});
      await expect(restart).toBeFocused();
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'detached'});
    };
    const editor = page.locator('[data-document-tab][data-active=true] .document-editor');
    const type = async (target, paragraph, added) => {
      await target.getByText(paragraph, {exact:true}).click();
      await target.keyboard.press('End');
      await target.keyboard.type(added);
    };
    const measurement = page.getByRole('textbox', {name:'Measurement name'});
    const setScreenMode = async mode => {
      await page.evaluate(mode => { window.__screenMode = mode; }, mode);
      await page.getByRole('tab', {name:/^Measurements/}).click();
      await measurement.fill(`Voltage ${mode}`);
    };
    let documentSaves = 0;
    page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/api/document')) documentSaves++; });
    const saved = async () => ({documents:documentSaves, screens:await page.evaluate(() => window.__screenSaves ?? 0)});
    const installs = () => page.evaluate(() => window.__installs);
    // Manual review: opens the same state again in Korean, so its reasons are Korean too.
    const capture = async (name, prepare = async () => {}) => {
      if (!screenshots) return;
      const preference = (key, value) => page.evaluate(({key,value}) => {
        localStorage.setItem(key, value);
        window.dispatchEvent(new StorageEvent('storage', {key, storageArea:localStorage}));
      }, {key:`${brand.storagePrefix}.${key}`, value});
      const reopen = async language => {
        await review.getByRole('button').first().click();
        await preference('uiLanguage', language);
        await dialog.getByRole('button', {name:language === 'ko' ? '다시 시작하여 업데이트' : 'Restart to update', exact:true}).click();
        await review.waitFor();
      };
      await reopen('ko');
      await prepare();
      for (const theme of ['light', 'dark']) {
        await preference('theme', theme);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await page.screenshot({path:`tmp/save-before-update-770/${name}-1440-ko-${theme}.png`, animations:'disabled'});
      }
      await preference('theme', 'light');
      await reopen('en');
    };

    // While the Assistant works, both buttons ask first. Cancel changes nothing and returns the focus.
    const update = page.getByTestId('title-update');
    const asking = page.getByTestId('assistant-working');
    const cancel = asking.getByRole('button', {name:'Cancel', exact:true});
    const proceed = asking.getByRole('button', {name:'Update', exact:true});
    const roster = page.getByTestId('activity-bar').locator('[data-activity-id="assistant"]');
    const openUpdates = async () => {
      await settings.click();
      await dialog.getByRole('button', {name:'Updates', exact:true}).click();
    };
    const closeSettings = async () => {
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'detached'});
    };
    const holdList = () => { let release; listGate = new Promise(resolve => { release = resolve; }); return () => { listGate = undefined; release(); }; };
    // A quiet window does not follow the list, so another window of the same Host can start a conversation unseen.
    await expect.poll(() => reads).toBeGreaterThan(0);
    await expect(roster).toHaveAccessibleName('Expand Assistant roster');
    listed = true;
    await update.click();
    await expect(cancel).toBeFocused();
    await cancel.click();
    await asking.waitFor({state:'detached'});
    await expect(update).toBeFocused();
    listed = false;
    await expect(roster).toHaveAccessibleName('Expand Assistant roster');
    await openUpdates();
    listed = true;
    await restart.click();
    await cancel.click();
    await asking.waitFor({state:'detached'});
    await expect(restart).toBeFocused();
    expect(await installs()).toEqual([]);

    // Presses while the list is read are one request, asked wherever Settings then are.
    await closeSettings();
    listed = false;
    await expect(roster).toHaveAccessibleName('Expand Assistant roster');
    let releaseList = holdList();
    let before = reads;
    await update.click();
    await expect.poll(() => reads).toBe(before + 1);
    await openUpdates();
    await restart.click();
    await restart.click();
    await dialog.getByRole('button', {name:'Appearance & language', exact:true}).click();
    listed = true;
    releaseList();
    await expect(asking).toHaveCount(1);
    await cancel.click();
    await asking.waitFor({state:'detached'});
    await expect(asking).toHaveCount(0);
    expect(await installs()).toEqual([]);
    await closeSettings();
    // Without an answer the last known state decides, and the update still starts once.
    listed = false;
    await expect(roster).toHaveAccessibleName('Expand Assistant roster');
    releaseList = holdList();
    before = reads;
    await update.click();
    await expect.poll(() => reads).toBe(before + 1);
    await openUpdates();
    await restart.click();
    await expect.poll(installs).toEqual([true]);
    releaseList();
    await closeSettings();
    await expect(update).toBeEnabled();
    expect(await installs()).toEqual([true]);
    await page.evaluate(() => { window.__installs = []; });
    // A save that starts during the read refuses as it does before one.
    await type(page, 'Alpha.', ' First');
    let releaseFirstSave;
    const firstSave = new Promise(resolve => { releaseFirstSave = resolve; });
    const holdFirstSave = async route => { if (route.request().method() === 'POST') await firstSave; await route.continue(); };
    await page.route('**/api/document', holdFirstSave);
    releaseList = holdList();
    before = reads;
    await openUpdates();
    await restart.click();
    await expect.poll(() => reads).toBe(before + 1);
    await closeSettings();
    await page.getByRole('button', {name:'Save', exact:true}).click();
    await page.locator('[data-operation="saving"]').waitFor({state:'attached'});
    await update.click();
    listed = true;
    releaseList();
    try {
      await expect(page.locator('.notification-center').getByText(/A save is in progress\./)).toHaveCount(1);
      await expect(asking).toHaveCount(0);
    } finally { releaseFirstSave(); }
    await page.getByText('Saved', {exact:true}).filter({visible:true}).waitFor();
    await page.unroute('**/api/document', holdFirstSave);
    expect(await installs()).toEqual([]);

    await expect(roster).toHaveAccessibleName('Expand Assistant roster — Working…');
    await update.click();
    await expect(asking.getByRole('heading')).toHaveText('The Assistant is working. Update now?');
    await expect(cancel).toBeFocused();
    await page.keyboard.press('Enter');
    await asking.waitFor({state:'detached'});
    await expect(update).toBeFocused();
    await settings.click();
    await dialog.getByRole('button', {name:'Updates', exact:true}).click();
    await restart.click();
    await cancel.click();
    await asking.waitFor({state:'detached'});
    await expect(restart).toBeFocused();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
    expect(await installs()).toEqual([]);
    await update.click();
    await proceed.click();
    await expect.poll(installs).toEqual([true]);
    await expect(review).toHaveCount(0);

    // Unsaved work is the second question. A refusal that needs no decision comes without the first one.
    await type(page, 'Alpha. First', ' Edited');
    await update.click();
    await proceed.click();
    await expect(rows).toHaveText(['report.md']);
    await expect(asking).toHaveCount(0);
    await review.getByRole('button', {name:'Cancel', exact:true}).click();
    await review.waitFor({state:'detached'});
    await expect(update).toBeFocused();
    // A file the Host is still deleting refuses at once, although the Assistant works and a tab is unsaved.
    let releaseDeletion;
    const deletionGate = new Promise(resolve => { releaseDeletion = resolve; });
    const holdDeletion = async route => {
      if (route.request().method() !== 'DELETE') return route.fallback();
      // This Host may not delete outside its own test folder, so the reply is synthetic and the file stays listed.
      await deletionGate; await route.fulfill({json:{path:route.request().postDataJSON().path}});
    };
    await page.route('**/api/file', holdDeletion);
    const oldFile = page.getByRole('treeitem', {name:'old.md', exact:true});
    try {
      await oldFile.click({button:'right'});
      await page.getByRole('menuitem', {name:'Delete file…', exact:true}).click();
      await page.getByRole('dialog').getByRole('button', {name:'Delete file', exact:true}).click();
      await expect(oldFile).toHaveAttribute('aria-busy', 'true');
      await update.click();
      await expect(page.locator('.notification-center').getByText('Wait for the current file operation to finish.')).toHaveCount(1);
      expect(await installs()).toEqual([true, false]);
      await expect(asking).toHaveCount(0);
      await expect(review).toHaveCount(0);
    } finally { releaseDeletion(); }
    await expect(oldFile).not.toHaveAttribute('aria-busy');
    await page.unroute('**/api/file', holdDeletion);
    await update.click();
    await cancel.click();
    await asking.waitFor({state:'detached'});
    await expect(update).toBeFocused();
    let releaseSave;
    const saveGate = new Promise(resolve => { releaseSave = resolve; });
    const holdSave = async route => { if (route.request().method() === 'POST') await saveGate; await route.continue(); };
    await page.route('**/api/document', holdSave);
    try {
      await page.getByRole('button', {name:'Save', exact:true}).click();
      await page.locator('[data-operation="saving"]').waitFor({state:'attached'});
      await settings.click();
      await dialog.getByRole('button', {name:'Updates', exact:true}).click();
      await restart.click();
      await expect(page.getByTestId('update-problem')).toContainText('A save is in progress.');
      await expect(asking).toHaveCount(0);
    } finally { releaseSave(); }
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
    await page.getByText('Saved', {exact:true}).filter({visible:true}).waitFor();
    await page.unroute('**/api/document', holdSave);

    // A conversation waiting for the user asks too, and the question stays after that conversation ends.
    activity = {status:'waitingForUser', summary:'Which period?'};
    await expect(roster).toHaveAccessibleName('Expand Assistant roster — Needs your attention');
    await update.click();
    await asking.waitFor();
    activity = {status:'completed', turnId:'turn-1', summary:'Done'};
    await expect(page.locator('[data-activity-id="assistant"]')).toHaveAttribute('aria-label', 'Expand Assistant roster — Completed (unread)');
    await expect(asking).toBeVisible();
    await cancel.click();
    await asking.waitFor({state:'detached'});

    // From here no conversation works, so unsaved tabs are the only question.
    await page.evaluate(() => { window.__installs = []; });
    documentSaves = 0;
    await type(page, 'Alpha. First Edited', ' More');
    await update.click();
    await expect(rows).toHaveText(['report.md']);
    await review.getByRole('button', {name:'Cancel', exact:true}).click();
    await review.waitFor({state:'detached'});
    await expect(update).toBeFocused();
    await page.getByTestId('activity-bar').getByRole('button', {name:'Measurements', exact:true}).click();

    // One tab that cannot be saved here keeps the others from being saved too.
    await setScreenMode('none');
    await askToUpdate();
    await expect(review.getByRole('heading')).toHaveText('2 tabs have unsaved changes');
    await expect(rows).toHaveText(['report.md', /^Measurements\s*This screen cannot be saved from here\./]);
    await expect(saveAll).toHaveCount(0);
    await capture('blocked');
    await leaveReview('Close');
    expect(await saved()).toEqual({documents:0, screens:0});

    // The first failure stops the rest and names its tab.
    await setScreenMode('fail');
    const refuseSave = route => route.request().method() === 'POST' ? route.fulfill({status:500, json:{error:'The disk is full.'}}) : route.continue();
    await page.route('**/api/document', refuseSave);
    await askToUpdate();
    await capture('confirm');
    await expectSteadyLayout(review, () => saveAll.click());
    await expect(rows.getByText('report.md', {exact:true})).toHaveAccessibleDescription(/The disk is full\./);
    await expect(saveAll).toBeFocused();
    expect(await saved()).toEqual({documents:1, screens:0});
    await capture('failed', async () => {
      await review.getByRole('button', {name:'모두 저장하고 업데이트', exact:true}).click();
      await page.locator('.field-error-popover [role=alert]').waitFor();
    });
    await page.unroute('**/api/document', refuseSave);
    // Retrying saves the document; a rejected screen Save keeps its own reason.
    documentSaves = 0;
    await saveAll.click();
    await expect(rows).toHaveText(['Measurements']);
    await expect(rows.getByText('Measurements', {exact:true})).toHaveAccessibleDescription('Measurement could not be saved.');
    expect(await saved()).toEqual({documents:1, screens:1});
    await leaveReview('Cancel');
    await expect(page.getByRole('tab', {name:'report.md', exact:true})).toBeVisible();

    // Work that remains after Save is refused by the restart check, not discarded.
    expect(await installs()).toEqual([]);
    await setScreenMode('edited');
    await askToUpdate();
    await saveAll.click();
    await expect(saveAll).toHaveAccessibleDescription('Save or discard changes in open plugin screens before continuing.');
    expect(await installs()).toEqual([false]);
    await leaveReview('Cancel');

    // A hidden screen's location picker works above Settings. Cancelling it stops the update.
    await setScreenMode('choose');
    await page.getByRole('tab', {name:'report.md', exact:true}).click();
    await type(page, 'Alpha. First Edited More', ' Again');
    await askToUpdate();
    await saveAll.click();
    const picker = page.getByRole('dialog', {name:'Save measurement', exact:true});
    await expect(picker.getByRole('textbox', {name:'New file name', exact:true})).toBeFocused();
    expect((await saved()).documents).toBe(2);
    await page.keyboard.press('Escape');
    await picker.waitFor({state:'detached'});
    await expect(dialog).toBeVisible();
    await expect(rows).toHaveText(['Measurements']);
    await expect(rows.getByText('Measurements', {exact:true})).toHaveAccessibleDescription('Saving did not finish. Check the tab.');
    await expect(saveAll).toBeFocused();
    expect(await installs()).toEqual([false]);
    await page.keyboard.press('Enter');
    await picker.getByRole('button', {name:'Create', exact:true}).click();
    await expect.poll(installs).toEqual([false, true]);
    await review.waitFor({state:'detached'});
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
    // The saved tabs stay open.
    await expect(page.getByRole('tab', {name:'Measurements', exact:true})).toBeVisible();
    await page.getByRole('tab', {name:'report.md', exact:true}).click();
    await expect(editor).toContainText('Alpha. First Edited More Again');

    // A tab in another window is named here and saved there.
    const popup = page.waitForEvent('popup');
    await page.getByRole('tab', {name:'report.md', exact:true}).click({button:'right'});
    await page.getByRole('menuitem', {name:'Move to new window', exact:true}).click();
    child = await popup;
    await expect(child.getByTestId('title-update'), 'a detached window has no Update button').toHaveCount(0);
    await type(child, 'Alpha. First Edited More Again', ' Detached');
    await child.getByRole('tab', {name:'report.md, Unsaved changes', exact:true}).waitFor();
    await page.bringToFront();
    await askToUpdate();
    await expect(rows).toHaveText([/^report\.md\s*Open in another window\. Save your changes, then restart to update\.$/]);
    await expect(saveAll).toHaveCount(0);
    await leaveReview('Close');
    expect(await installs()).toEqual([false, true]);
    await child.bringToFront();
    await child.keyboard.press('Control+S');
    await child.getByRole('tab', {name:'report.md', exact:true}).waitFor();
    await clickAndWaitForPageClose(child.getByRole('button', {name:'Close report.md', exact:true}));
    return { installs: await installs() };
  } finally {
    if (child && !child.isClosed()) await child.close();
    await bridge.dispose();
    await context.unroute('**/daemon/health', health);
  }
}
