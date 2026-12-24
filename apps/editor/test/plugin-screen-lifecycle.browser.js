async (page, {brand, expect, screenshots, openFolderPicker, openPath, pluginFixture, enableFolderTrash, clickAndWaitForPageClose}) => {
  let revision = 1;
  let watchFiles = false;
  const revisionCode = `export default function Screen({React,ui,invoke,storage,channel,fileOpen,setCurrentFile,currentFileRevision}) {
    const h = React.createElement;
    const [file,setFile] = React.useState(fileOpen?.path);
    const [loaded,setLoaded] = React.useState();
    const [saving,setSaving] = React.useState(false);
    const [revisionBeforeSave,setRevisionBeforeSave] = React.useState();
    const [viewRange,setViewRange] = React.useState();
    const [signals,setSignals] = React.useState(0);
    React.useEffect(() => {
      let active = true;
      const read = () => storage.get('view-range').then(range => { if (active) setViewRange(range ?? 'Default'); });
      const stop = channel.subscribe(message => {
        if (message?.type !== 'view-changed') return;
        setSignals(count => count + 1);
        void read();
      });
      void read();
      return () => { active = false; stop(); };
    }, [storage,channel]);
    React.useEffect(() => {
      if (!file) return;
      let active = true;
      invoke('read-measurement',{file}).then(revision => { if (active) setLoaded(revision); });
      return () => { active = false; };
    }, [file]);
    const observed = currentFileRevision?.path === file ? currentFileRevision?.revision : undefined;
    React.useEffect(() => {
      if (observed !== undefined && observed !== revisionBeforeSave) setRevisionBeforeSave(undefined);
    }, [observed, revisionBeforeSave]);
    const status = saving ? 'Saving' : !loaded || observed === undefined ? 'Waiting'
      : observed === loaded || observed === revisionBeforeSave ? 'Current' : 'Changed';
    const save = async () => {
      setSaving(true);
      try {
        const revision = await invoke('save-measurement',{file});
        setRevisionBeforeSave(loaded);
        setLoaded(revision);
      }
      finally { setSaving(false); }
    };
    return h(ui.ScreenLayout,null,
      !file && h(ui.Button,{onClick:()=>{
        invoke('update-view',{range:'not in report'}).catch(()=>{});
        throw new Error('Fixture button failure');
      }},'Trigger measurement errors'),
      !file && h(ui.Button,{onClick:()=>{ const file = ${JSON.stringify(pluginFixture.measurementPath)}; setCurrentFile(file); setFile(file); }},'Watch measurement'),
      file && h(ui.Button,{onClick:save},'Save measurement'),
      h('output',{'aria-label':'Measurement revision','data-revision':observed},status),
      h('output',{'aria-label':'View range','data-signals':signals},viewRange));
  }`;
  const unsavedCode = `export default function(React){return function Screen({ui,language,setUnsaved,pickPath,storage}) {
    const h = React.createElement;
    const [label,setLabel] = React.useState('');
    const [dirty,setDirty] = React.useState(false);
    const [response,setResponse] = React.useState('none');
    const saves = {
      none: undefined,
      choose: async () => Boolean(await pickPath({kind:'newFile',extension:'.csv',title:'Save measurement',defaultName:'measurement'})),
      decline: () => false,
      fail: () => { throw new Error('Measurement could not be saved.'); },
      succeed: () => true,
      wait: async () => { await storage.set('measurement',label); return true; },
    };
    React.useLayoutEffect(() => { setUnsaved?.(dirty,{save:saves[response]}); });
    const fieldName = language === 'ko' ? '측정 이름' : 'Measurement name';
    return h(ui.ScreenLayout,null,
      h('label',null,fieldName,h(ui.Input,{value:label,'data-reports-unsaved':typeof setUnsaved === 'function',onChange:event=>{setLabel(event.target.value);setDirty(true);}})),
      label && h(ui.Select,{label:'Save response',value:response,
        options:[['none','No save'],['choose','Choose location'],['decline','Decline'],['fail','Fail'],['succeed','Succeed'],['wait','Wait for storage']].map(([value,label])=>({value,label})),
        onValueChange:setResponse}),
      h(ui.Button,{onClick:()=>setDirty(false)},language === 'ko' ? '변경 표시 지우기' : 'Clear unsaved state'));
  }}`;
  const screenCatalogRoute = route => watchFiles ? route.fallback() : route.fulfill({json:{screens:[{
    plugin:'fixture.code',id:'main',entry:'screen.jsx',title:'Measurements',icon:'ChartColumn',primary:true,
    code:unsavedCode,codeRevision:String(revision),
    fileActions:[{id:'review',label:'Review measurement',screenId:'main',extensions:['.csv'],openByDefault:true}],
  }],receipt:{outcome:'success'}}});
  await page.route('**/api/plugin-screens', screenCatalogRoute);
  const probeOrigin = page.url().split('/').slice(0,3).join('/');
  const initial = await (await page.request.get(probeOrigin+'/api/document',{headers:{Connection:'close'}})).json();
  const root = initial.allowedRoots[0];
  const probeDocumentPath = [root,'fixture','a.md'].join(root.includes('\\')?'\\':'/');
  const shortcutDocumentPath = [root,'fixture','figure-reference.md'].join(root.includes('\\')?'\\':'/');
  await page.reload();
  await page.setViewportSize({width:1440,height:1000});
  {
    const openMeasurements = page.getByTestId('activity-bar').getByRole('button',{name:'Measurements',exact:true});
    const closeMeasurements = page.getByRole('button',{name:'Close Measurements',exact:true});
    const measurementName = page.getByRole('textbox',{name:'Measurement name'});
    const dirtyScreen = page.getByRole('tab',{name:'Measurements, Unsaved changes',exact:true});
    const closeConfirmation = page.getByRole('dialog');
    const discardScreen = page.getByRole('dialog',{name:'Discard changes to “Measurements”?',exact:true}).getByRole('button',{name:'Discard and close',exact:true});
    const chooseSaveResponse = (response, windowPage = page) =>
      windowPage.getByRole('combobox',{name:'Save response'}).selectOption({label:response});
    const saveConfirmation = page.getByRole('dialog',{name:'Save changes to “Measurements”?',exact:true});
    const saveScreen = saveConfirmation.getByRole('button',{name:'Save',exact:true});
    const dontSaveScreen = saveConfirmation.getByRole('button',{name:"Don't save",exact:true});
    const unloadProtected = () => page.evaluate(() => {
      const event = new Event('beforeunload',{cancelable:true});
      window.dispatchEvent(event);
      return event.defaultPrevented;
    });
    const preference = (key,value) => page.evaluate(({key,value}) => {
      localStorage.setItem(key,value);
      window.dispatchEvent(new StorageEvent('storage',{key,storageArea:localStorage}));
    }, {key:`${brand.storagePrefix}.${key}`,value});
    const captureReview = async (action, protectedAction, ready) => {
      await preference('uiLanguage','ko');
      for (const theme of ['light','dark']) {
        await preference('theme',theme);
        await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
        await ready();
        const phase = protectedAction ? 'after' : 'before';
        await page.screenshot({path:`tmp/screen-unsaved-${action}-${phase}-1440-ko-${theme}.png`,
          animations:'disabled',mask:[page.locator('.activity-bar-status')]});
      }
      await preference('theme','light');
      await preference('uiLanguage','en');
    };
    if (screenshots) {
      await preference('uiLanguage','ko');
      await openMeasurements.click();
      const field = page.getByRole('textbox',{name:'측정 이름'});
      await field.fill('전압 스윕');
      const supported = await field.getAttribute('data-reports-unsaved') === 'true';
      for (const theme of ['light','dark']) {
        await preference('theme',theme);
        await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
        const capture = async state => {
          await page.mouse.move(1050,350);
          await page.screenshot({path:`tmp/screen-unsaved-${state}-1440-ko-${theme}.png`,animations:'disabled',mask:[page.locator('.activity-bar-status')]});
        };
        await capture(supported ? 'tab' : 'before');
        if (supported) {
          await expect(page.getByRole('tab',{name:'Measurements, 저장하지 않은 변경 사항',exact:true})).toBeVisible();
          await page.getByRole('button',{name:'Measurements 닫기',exact:true}).click();
          await expect(closeConfirmation.getByRole('button',{name:'버리고 닫기',exact:true})).toBeVisible();
          await capture('after');
          await closeConfirmation.getByRole('button',{name:'취소',exact:true}).click();
          await expect(closeConfirmation).toHaveCount(0);
        }
      }
      await preference('theme','light');
      await preference('uiLanguage','en');
      if (supported) await page.getByRole('button',{name:'Clear unsaved state',exact:true}).click();
      await closeMeasurements.click();
    }
    await openMeasurements.click();
    await measurementName.fill('Voltage sweep');
    await chooseSaveResponse('Succeed');
    await chooseSaveResponse('No save');
    const screenTab = await dirtyScreen.boundingBox();
    await closeMeasurements.click();
    await expect(discardScreen).toBeVisible();
    await expect.poll(async()=>Math.abs((await closeConfirmation.boundingBox()).x-screenTab.x)).toBeLessThan(1);
    expect((await closeConfirmation.boundingBox()).y).toBeGreaterThan(screenTab.y+screenTab.height);
    await expect(closeConfirmation.getByRole('button')).toHaveCount(2);
    await closeConfirmation.getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(closeMeasurements).toBeFocused();
    await expect(dirtyScreen).toHaveAttribute('aria-selected','true');
    await expect(measurementName).toHaveValue('Voltage sweep');
    await chooseSaveResponse('Succeed');
    expect(await unloadProtected()).toBe(true);
    const moveAction = (windowPage, name) => windowPage.getByRole('menuitem',{name,exact:true});
    const clearEdits = windowPage => windowPage.getByRole('button',{name:'Clear unsaved state',exact:true});
    const guardMove = async (windowPage, actionName) => {
      await windowPage.getByRole('tab',{name:'Measurements, Unsaved changes',exact:true}).click({button:'right'});
      const action = moveAction(windowPage, actionName);
      await expect(action).toBeVisible();
      await expect.soft(action).toHaveAttribute('aria-disabled','true',{timeout:1200});
      await action.hover();
      await expect.soft(windowPage.getByText('Save or discard changes before moving.',{exact:true})).toBeVisible({timeout:1500});
      if (screenshots && windowPage === page) {
        const blocked = await action.getAttribute('aria-disabled') === 'true';
        await captureReview('move', blocked, async () => {
          await moveAction(page,'새 창으로 옮기기').hover();
          if (blocked) await expect(page.getByText('변경을 저장하거나 버린 뒤 옮길 수 있습니다',{exact:true})).toBeVisible();
        });
      }
      await windowPage.keyboard.press('Escape');
      await windowPage.keyboard.press('Escape');
      await expect(action).toHaveCount(0);
    };
    await guardMove(page, 'Move to new window');
    // A real drag cannot leave the page; the shell judges the dragend point outside the window frame.
    const dragOutOfWindow = name => page.getByRole('tab',{name,exact:true}).evaluate(tab => {
      const dataTransfer = new DataTransfer();
      tab.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer}));
      tab.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer,screenX:window.screenX + window.outerWidth + 40,screenY:window.screenY + 40}));
    });
    await dragOutOfWindow('Measurements, Unsaved changes');
    // This scenario hides floating notifications; the refusal is still registered in the center.
    await expect(page.locator('.notification-center')).toContainText('Save or discard changes before moving.');
    await expect(dirtyScreen).toHaveAttribute('aria-selected','true');
    await closeMeasurements.click();
    await dontSaveScreen.click();
    await expect(closeMeasurements).toHaveCount(0);
    expect(await unloadProtected()).toBe(false);

    await openMeasurements.click();
    await measurementName.fill('Saved sweep');
    await clearEdits(page).click();
    await expect(dirtyScreen).toHaveCount(0);
    // The child reads the same synthetic screen catalog through the browser context.
    await page.context().route('**/api/plugin-screens', screenCatalogRoute);
    try {
      const popup = page.waitForEvent('popup');
      await dragOutOfWindow('Measurements');
      const child = await popup;
      const childField = child.getByRole('textbox',{name:'Measurement name'});
      await childField.fill('Detached sweep');
      await chooseSaveResponse('Choose location',child);
      await child.getByRole('button',{name:'Close Measurements',exact:true}).click();
      await child.getByRole('dialog').getByRole('button',{name:'Save',exact:true}).click();
      const childForm = child.getByRole('dialog',{name:'Save measurement',exact:true});
      await childForm.getByRole('button',{name:'Edit path',exact:true}).click();
      await childForm.getByTestId('folder-path').fill(probeDocumentPath.slice(0,-'a.md'.length));
      await childForm.getByTestId('folder-path').press('Enter');
      await expect(childForm.getByTestId('new-file-directory')).toHaveAttribute('title', probeDocumentPath.slice(0,-'/a.md'.length));
      await expect(page.getByTestId('folder')).toHaveCount(0);
      await childForm.getByRole('button',{name:'Cancel',exact:true}).click();
      await expect(childForm).toHaveCount(0);
      await chooseSaveResponse('Succeed',child);
      await guardMove(child, 'Return to main window');
      await expect(childField).toHaveValue('Detached sweep');
      await clearEdits(child).click();
      await child.getByRole('tab',{name:'Measurements',exact:true}).click({button:'right'});
      await clickAndWaitForPageClose(moveAction(child,'Return to main window'));
      await expect(measurementName).toBeVisible();
    } finally {
      await page.context().unroute('**/api/plugin-screens', screenCatalogRoute);
    }
    await closeMeasurements.click();
    await expect(closeMeasurements).toHaveCount(0);
    await expect(closeConfirmation).toHaveCount(0);

    const saveError = page.locator('.notification-center').getByText('Measurement could not be saved.',{exact:true});
    await openMeasurements.click();
    await measurementName.fill('Keep on cancel');
    await chooseSaveResponse('Choose location');
    await closeMeasurements.click();
    await expect(saveScreen).toBeVisible();
    if (screenshots) {
      await preference('uiLanguage','ko');
      await expect(page.getByRole('dialog',{name:'“Measurements”의 변경 사항을 저장할까요?',exact:true})).toBeVisible();
      await page.screenshot({path:'tmp/2388-screen-save-dialog-1440-ko-light.png',animations:'disabled',mask:[page.locator('.activity-bar-status')]});
      await preference('uiLanguage','en');
    }
    await saveScreen.click();
    const saveLocation = page.getByRole('dialog',{name:'Save measurement',exact:true});
    await expect(saveLocation).toBeVisible();
    await saveLocation.getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(saveConfirmation).toHaveCount(0);
    await expect(closeMeasurements).toBeFocused();
    await expect(dirtyScreen).toHaveAttribute('aria-selected','true');
    await expect(measurementName).toHaveValue('Keep on cancel');
    await expect(saveError).toHaveCount(0);
    await chooseSaveResponse('Fail');
    await closeMeasurements.click();
    await saveScreen.click();
    await expect(saveConfirmation).toHaveCount(0);
    await expect(closeMeasurements).toBeFocused();
    await expect(saveError).toHaveCount(1);
    await expect(measurementName).toHaveValue('Keep on cancel');
    await chooseSaveResponse('Succeed');
    await closeMeasurements.click();
    await saveScreen.click();
    await expect(closeMeasurements).toHaveCount(0);

    await openMeasurements.click();
    await measurementName.fill('Previous revision');
    await expect(dirtyScreen).toBeVisible();
    await closeMeasurements.click();
    await expect(discardScreen).toBeVisible();
    revision++;
    await page.evaluate(() => window.dispatchEvent(new Event('plugins-changed')));
    await expect(closeConfirmation).toHaveCount(0);
    await expect(measurementName).toHaveValue('');
    await expect(dirtyScreen).toHaveCount(0);

    let finishStorage;
    const storageGate = new Promise(resolve => { finishStorage = resolve; });
    const holdStorage = async route => {
      if (route.request().postDataJSON()?.action !== 'screen-storage') return route.fallback();
      await storageGate;
      await route.fulfill({json:{receipt:{outcome:'success'}}});
    };
    await page.route('**/api/plugins',holdStorage);
    try {
      await measurementName.fill('Saving previous revision');
      await chooseSaveResponse('Wait for storage');
      await measurementName.fill('Latest draft');
      await closeMeasurements.click();
      const saving = page.waitForRequest(request => request.url().endsWith('/api/plugins') &&
        request.method() === 'POST' && request.postDataJSON()?.action === 'screen-storage');
      await saveScreen.click();
      const storage = await saving;
      expect(storage.postDataJSON().value).toBe('Latest draft');
      await expect(saveScreen).toBeDisabled();
      await expect(dontSaveScreen).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(saveConfirmation).toBeVisible();
      revision++;
      await page.evaluate(() => window.dispatchEvent(new Event('plugins-changed')));
      await expect(closeConfirmation).toHaveCount(0);
      await expect(measurementName).toHaveValue('');
      await measurementName.fill('Replacement revision');
      finishStorage();
      expect((await storage.response()).ok()).toBe(true);
      await expect(dirtyScreen).toHaveAttribute('aria-selected','true');
      await expect(measurementName).toHaveValue('Replacement revision');
    } finally {
      finishStorage();
      await page.unroute('**/api/plugins',holdStorage);
    }

    await measurementName.fill('Review together');
    await chooseSaveResponse('Decline');
    await openPath(page,probeDocumentPath);
    await page.locator('.tiptap:visible').click();
    await page.keyboard.insertText(' mixed close draft');
    await openPath(page,shortcutDocumentPath);
    await page.getByRole('tab',{name:'figure-reference.md',exact:true}).click({button:'right'});
    await page.getByRole('menuitem',{name:'Close Others',exact:true}).click();
    await expect(saveConfirmation).toContainText('Measurements');
    const centered = () => expect.poll(() => closeConfirmation.evaluate(node => {
      const r = node.getBoundingClientRect();
      return Math.max(Math.abs(r.x+r.width/2-innerWidth/2),Math.abs(r.y+r.height/2-innerHeight/2));
    })).toBeLessThan(1);
    await expect(closeConfirmation).toHaveAccessibleDescription('1 more to review');
    await centered();
    await saveScreen.click();
    await expect(closeConfirmation).toHaveAccessibleName('Save changes to “a.md”?');
    await centered();
    await expect(closeConfirmation.getByRole('button',{name:'Save',exact:true})).toBeVisible();
    if (screenshots) {
      await preference('uiLanguage','ko');
      await expect(page.getByRole('dialog',{name:'“a.md”의 변경 사항을 저장할까요?',exact:true})).toBeVisible();
      await page.screenshot({path:'tmp/2388-document-save-dialog-1440-ko-light.png',animations:'disabled',mask:[page.locator('.activity-bar-status')]});
      await preference('uiLanguage','en');
    }
    await closeConfirmation.getByRole('button',{name:"Don't save",exact:true}).click();
    await expect(closeConfirmation).toHaveCount(0);
    await expect(page.getByRole('tab',{name:/^a\.md/})).toHaveCount(0);
    await expect(dirtyScreen).toHaveAttribute('aria-selected','false');
    await expect(page.getByRole('tab',{name:'figure-reference.md',exact:true})).toHaveAttribute('aria-selected','true');
    await closeMeasurements.click();
    await dontSaveScreen.click();
    await page.getByRole('button',{name:'Close figure-reference.md',exact:true}).click();

    await enableFolderTrash();
    const reviewFolder = page.getByRole('treeitem',{name:'unsaved-review',exact:true});
    await reviewFolder.press('ArrowRight');
    const reviewFile = page.getByRole('treeitem',{name:'review.csv',exact:true});
    await reviewFile.dblclick();
    await measurementName.fill('Keep the review');
    await chooseSaveResponse('Succeed');
    const dirtyReview = page.getByRole('tab',{name:'review.csv, Unsaved changes',exact:true});
    await expect(dirtyReview).toBeVisible();
    const deleteFromExplorer = async (row, action) => {
      await row.click({button:'right'});
      await page.getByRole('menuitem',{name:action,exact:true}).click();
    };
    const cancelDelete = async () => {
      await closeConfirmation.getByRole('button',{name:'Cancel',exact:true}).click();
      await expect(closeConfirmation).toHaveCount(0);
    };
    await deleteFromExplorer(reviewFile,'Delete file…');
    const discardFile = closeConfirmation.getByRole('button',{name:'Delete and discard changes',exact:true});
    await expect.soft(discardFile).toBeVisible({timeout:1200});
    await expect.soft(closeConfirmation).toContainText('Unsaved changes will be discarded.',{timeout:1200});
    if (screenshots) {
      const warned = await discardFile.isVisible();
      await captureReview('delete', warned, () => expect(closeConfirmation.getByRole('button',{
        name: warned ? '삭제하고 변경 버리기' : '휴지통으로 이동',exact:true,
      })).toBeVisible());
    }
    await cancelDelete();
    await deleteFromExplorer(reviewFolder,'Delete folder…');
    const trashFolder = closeConfirmation.getByRole('button',{name:'Move to Trash',exact:true});
    await trashFolder.click();
    // This window already knows, so the open confirmation shows it without asking the Host.
    await expect.soft(trashFolder).toHaveAccessibleDescription(/Save or discard changes in these tabs.*review\.csv/,{timeout:1500});
    await cancelDelete();
    await expect(dirtyReview).toBeVisible();
    await expect(measurementName).toHaveValue('Keep the review');
    await page.getByRole('button',{name:'Close review.csv',exact:true}).click();
    await page.getByRole('dialog',{name:'Save changes to “review.csv”?',exact:true})
      .getByRole('button',{name:"Don't save",exact:true}).click();
    await expect(dirtyReview).toHaveCount(0);
    await page.unroute('**/api/folder-trash');
    await page.unroute('**/api/host-capabilities');
  }
  {
    watchFiles = true;
    const checkScreen = async (capture = false, file) => {
      const result = await page.request.post(probeOrigin + '/api/plugin-screens', {
        headers: {Origin:probeOrigin}, data: {action:'check-screen',plugin:'fixture.code', file, ...(capture ? {capture} : {})},
      });
      const reply = await result.json();
      expect(reply).toMatchObject({plugin:'fixture.code',screen:'main',settled:true,
        receipt:{operation:'plugins.check-screen',version:1,outcome:'success'}});
      return reply;
    };
    expect(pluginFixture.installMeasurementScreen(revisionCode).receipt.outcome).toBe('success');
    await page.evaluate(() => window.dispatchEvent(new Event('plugins-changed')));
    let finishSave;
    const saveReceipt = new Promise(resolve => { finishSave = resolve; });
    let resumeObservation;
    const observation = new Promise(resolve => { resumeObservation = resolve; });
    const holdObservation = async route => { await observation; await route.fallback(); };
    let saves = 0;
    const measurementOperations = async route => {
      const body = route.request().postDataJSON();
      if (body?.action === 'screen-storage' || body?.operation === 'fixture.code.update-view') return route.continue();
      if (body?.plugin !== 'fixture.code' || !['fixture.code.read-measurement','fixture.code.save-measurement'].includes(body.operation)) return route.fallback();
      const saving = body.operation === 'fixture.code.save-measurement';
      const result = pluginFixture.measurementRevision(body.input.file, saving ? 'time,value\n00:00,' + (41 + ++saves) + '\n' : undefined);
      if (saving) await saveReceipt;
      await route.fulfill({json:{result,receipt:{outcome:'success'}}});
    };
    await page.route('**/api/plugins', measurementOperations);
    const status = windowPage => windowPage.getByLabel('Measurement revision');
    const visibleStatus = windowPage => status(windowPage).filter({visible:true});
    const row = name => page.getByRole('treeitem',{name,exact:true});
    try {
      await page.getByTestId('activity-bar').getByRole('button',{name:'Measurements',exact:true}).click();
      await page.getByRole('button',{name:'Watch measurement'}).click();
      await expect(visibleStatus(page)).toHaveText('Current');
      pluginFixture.measurementRevision(pluginFixture.measurementPath,'time,value\n00:00,18\n');
      await expect(visibleStatus(page)).toHaveText('Changed');
      await page.getByRole('button',{name:'Close Measurements',exact:true}).click();

      await row('measurements.CSV').dblclick();
      await expect(visibleStatus(page)).toHaveText('Current');
      await row('review.csv').dblclick();
      await expect(visibleStatus(page)).toHaveText('Current');
      const reviewPath = await row('review.csv').getAttribute('data-path');
      const refuseReview = route => {
        const paths = route.request().url().match(/[?&]paths=([^&]+)/)?.[1];
        return paths && JSON.parse(decodeURIComponent(paths.replaceAll('+',' '))).includes(reviewPath)
          ? route.fulfill({status:403,json:{error:'Path is outside the allowed folders.'}})
          : route.fallback();
      };
      await page.route('**/api/folder-version?**', refuseReview);
      try {
        await page.waitForResponse(response => response.url().includes('/api/folder-version?') && response.status() === 403);
        const changed = pluginFixture.measurementRevision(pluginFixture.measurementPath,'time,value\n00:00,24\n');
        await expect.soft(status(page).filter({visible:false}), 'A refused screen path must leave other screens observable').toHaveAttribute('data-revision',changed);
      } finally {
        await page.unroute('**/api/folder-version?**', refuseReview);
      }
      await expect(visibleStatus(page)).toHaveText('Current');

      const beforeSave = pluginFixture.measurementRevision(reviewPath);
      await page.getByRole('button',{name:'Save measurement'}).click();
      await expect.poll(() => pluginFixture.measurementRevision(reviewPath)).not.toBe(beforeSave);
      await expect(visibleStatus(page)).toHaveAttribute('data-revision',pluginFixture.measurementRevision(reviewPath));
      await expect(visibleStatus(page)).toHaveText('Saving');
      finishSave();
      await expect(visibleStatus(page)).toHaveText('Current');

      await page.route('**/api/folder-version?**', holdObservation);
      const previous = pluginFixture.measurementRevision(reviewPath);
      await page.getByRole('button',{name:'Save measurement'}).click();
      await expect.poll(() => pluginFixture.measurementRevision(reviewPath)).not.toBe(previous);
      await expect(visibleStatus(page)).toHaveText('Current');
      await expect(visibleStatus(page)).toHaveAttribute('data-revision',previous);
      resumeObservation();
      await page.unroute('**/api/folder-version?**', holdObservation);
      await expect(visibleStatus(page)).toHaveAttribute('data-revision',pluginFixture.measurementRevision(reviewPath));
      await expect(visibleStatus(page)).toHaveText('Current');

      await page.context().route('**/api/plugin-screens', screenCatalogRoute);
      await page.context().route('**/api/plugins', measurementOperations);
      await page.getByTestId('activity-bar').getByRole('button',{name:'Measurements',exact:true}).click();
      await page.getByRole('tab',{name:'Measurements',exact:true}).click({button:'right'});
      const popup = page.waitForEvent('popup');
      await page.getByRole('menuitem',{name:'Move to new window',exact:true}).click();
      const child = await popup;
      await child.getByRole('button',{name:'Watch measurement'}).click();
      await expect(visibleStatus(child)).toHaveText('Current');
      const ranges = windowPage => windowPage.getByLabel('View range', { exact: true });
      const hiddenRange = ranges(page).filter({visible:false});
      const activeRange = ranges(page).filter({visible:true});
      await expect(hiddenRange).toHaveText('Default');
      await expect(activeRange).toHaveText('Default');
      await expect(ranges(child)).toHaveText('Default');
      const folder = page.getByTestId('folder');
      const rootPath = await folder.getAttribute('data-root');
      await folder.locator('[data-folder-menu]').click();
      await page.getByRole('menuitem',{name:'Close folder',exact:true}).click();
      await expect(folder).toHaveCount(0);
      // No tree in either window. A refused path must not suppress revisions or signals.
      await page.route('**/api/folder-version?**', refuseReview);
      const outside = pluginFixture.measurementRevision(pluginFixture.measurementPath,'time,value\n00:00,29\n');
      await page.waitForResponse(response => response.url().includes('screenSignals=') && response.status() === 403);
      await expect(visibleStatus(child)).toHaveAttribute('data-revision',outside);
      await expect(status(page).filter({visible:false})).toHaveAttribute('data-revision',outside);
      expect(pluginFixture.updateMeasurementView(32).receipt.outcome).toBe('success');
      await expect(hiddenRange).toHaveText('32');
      await expect(activeRange).toHaveText('32');
      await expect(ranges(child)).toHaveText('32');
      await expect(hiddenRange).toHaveAttribute('data-signals','1');
      await expect(activeRange).toHaveAttribute('data-signals','1');
      await expect(ranges(child)).toHaveAttribute('data-signals','1');
      await page.unroute('**/api/folder-version?**', refuseReview);
      // Hold a real revision response until its tab is gone. The next poll must drop that path.
      const stale = Promise.withResolvers();
      const poll = /\/api\/folder-version\?.*measurements\.CSV/;
      await page.route(poll, async route => {
        pluginFixture.measurementRevision(pluginFixture.measurementPath,'time,value\n00:00,31\n');
        const response = await route.fetch();
        stale.resolve({route,response});
      }, {times:1});
      const {route,response} = await stale.promise;
      await page.getByRole('button',{name:'Close measurements.CSV',exact:true}).click();
      const following = page.waitForRequest(request => request.url().includes('screenSignals='));
      await route.fulfill({response});
      expect((await following).url()).not.toContain('measurements.CSV');
      await expect(status(page)).toHaveCount(1);
      const next = pluginFixture.measurementRevision(pluginFixture.measurementPath,'time,value\n00:00,32\n');
      await expect(visibleStatus(child)).toHaveAttribute('data-revision',next);
      await expect(visibleStatus(child)).toHaveText('Changed');
      await openFolderPicker(page);
      await page.getByTestId('folder-path').fill(rootPath);
      await page.getByTestId('folder-open').click();
      await row('measurements.CSV').click({button:'right'});
      await page.getByRole('menuitem',{name:'Rename…',exact:true}).click();
      const name = page.getByTestId('sidebar').getByRole('textbox',{name:'File name',exact:true});
      await name.fill('review-renamed');
      await name.press('Enter');
      await expect(name).toHaveAccessibleDescription('Return the document to the main window before moving or deleting it.');
      await name.press('Escape');
      await child.getByRole('tab',{name:'Measurements',exact:true}).click({button:'right'});
      await clickAndWaitForPageClose(child.getByRole('menuitem',{name:'Return to main window',exact:true}));
      await expect(activeRange).toHaveText('32');
      await page.waitForResponse(response => response.url().includes('screenSignals=') && response.ok());
      await expect(activeRange).toHaveAttribute('data-signals','0');
      await page.getByRole('button',{name:'Close Measurements',exact:true}).click();
      await page.getByRole('button',{name:'Close review.csv',exact:true}).click();

      await openPath(page,probeDocumentPath);
      const editor = page.locator('.tiptap:visible');
      await editor.click();
      await page.keyboard.insertText(' check focus');
      const first = await checkScreen();
      expect(first.errors).toEqual([]);
      await expect(editor).toBeFocused();
      await page.keyboard.press('Control+z');
      // Observe the actual uncaught event, suppressing only this fixture's default browser report.
      await page.evaluate(() => window.addEventListener('error', function expected(event) {
        if (event.error?.message !== 'Fixture button failure') return;
        event.preventDefault();
        window.removeEventListener('error', expected);
      }));
      await page.getByRole('button',{name:'Trigger measurement errors'}).click();
      const again = await checkScreen();
      expect(again.revision).toBe(first.revision);
      expect(again.errors).toEqual(expect.arrayContaining([
        {kind:'uncaught',message:'Fixture button failure'},
        {kind:'invoke',operation:'update-view',message:expect.stringMatching(/^Invalid operation input/)},
      ]));
      expect(JSON.stringify(again)).not.toContain('not in report');
      expect(pluginFixture.installMeasurementScreen(`export default function Screen({React,fileOpen}) {
        if (fileOpen) return React.createElement('output',{'aria-label':'Checked file'},fileOpen.path);
        throw new Error('Fixture screen failure after install');
      }`).receipt.outcome).toBe('success');
      const changed = await checkScreen(true);
      expect(changed.capture.unavailable).toBe('not_desktop');
      expect(changed.revision).not.toBe(first.revision);
      expect(changed.errors).toEqual([{kind:'render',message:'Fixture screen failure after install'}]);
      await page.getByRole('button',{name:'Close Measurements',exact:true}).click();
      await page.getByRole('button',{name:'Close a.md',exact:true}).click();
      await page.locator('.sidebar').getByRole('button',{name:'More actions',exact:true}).first().click();
      await page.getByRole('menuitem',{name:'Close folder',exact:true}).click();
      await expect(page.locator('.sidebar-folder-header')).toHaveCount(0);
      const targeted = await checkScreen(false, pluginFixture.measurementPath);
      expect(targeted.errors).toEqual([]);
      expect(targeted.capture).toBeUndefined();
      const checkedFile = page.getByLabel('Checked file',{exact:true});
      await expect(checkedFile).toBeVisible();
      await expect(checkedFile).toHaveText(pluginFixture.measurementPath);
      await page.getByRole('button',{name:'Close measurements.CSV',exact:true}).click();
    } finally {
      finishSave();
      resumeObservation();
      await page.unroute('**/api/folder-version?**', holdObservation);
      await page.unroute('**/api/plugins', measurementOperations);
      await page.context().unroute('**/api/plugins', measurementOperations);
      await page.context().unroute('**/api/plugin-screens', screenCatalogRoute);
      pluginFixture.cli(['plugins','unregister','fixture.code']);
      watchFiles = false;
    }
  }
}
