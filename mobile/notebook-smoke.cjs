// Isolated, task-specific UI check using the Android bridge adapter and real SQLite.
const {app,BrowserWindow,protocol,net}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..'),assets=path.join(root,'android/app/src/main/assets/app');
const dir=path.join(root,'.runtime','note-ui-'+Date.now());
fs.mkdirSync(dir,{recursive:true});
process.env.TOZ_ANDROID_TEST_DIR=dir;
app.setPath('userData',path.join(dir,'electron'));
protocol.registerSchemesAsPrivileged([{scheme:'toz',privileges:{standard:true,secure:true,supportFetchAPI:true}}]);
app.whenReady().then(async()=>{
  protocol.handle('toz',req=>net.fetch(pathToFileURL(path.join(assets,new URL(req.url).pathname)).href));
  const win=new BrowserWindow({width:390,height:844,show:false,useContentSize:true,webPreferences:{
    preload:path.join(__dirname,'test-preload.cjs'),contextIsolation:false,nodeIntegration:false,sandbox:false,offscreen:true,backgroundThrottling:false}});
  const js=code=>win.webContents.executeJavaScript(code,true);
  const errors=[];
  win.webContents.on('console-message',(_event,level,message)=>{if(level===3)errors.push(message);});
  const click=selector=>js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const capture=async name=>{
    await new Promise(resolve=>setTimeout(resolve,350));
    fs.writeFileSync(path.join(dir,name+'.png'),(await win.webContents.capturePage()).toPNG());
  };
  try{
    await win.loadURL('toz://app/index.html');
    await js(`window.q=s=>document.querySelector(s);window.make=title=>{
      q('.toolbar-add').click();const f=q('#new-form');f.elements.title.value=title;f.requestSubmit();
    };['取回修好的台灯','整理海岸拍摄底片','给装帧师回信','确定《潮汐》封面'].forEach(window.make)`);
    await click('[data-mobile-view=all]');
    await click('#task-list .task-title');
    await click('[data-page=notes]');
    const save=body=>js(`(()=>{const f=q('.note-editor'),box=f.querySelector('textarea');box.value=${JSON.stringify(body)};box.dispatchEvent(new Event('input'));f.requestSubmit();})()`);
    for(const text of ['暖白纸，保留颗粒。','第一版']){
      await click('[data-book=add]');await save(text);
    }
    await click('[data-book=more]');await click('[data-context-command=note-edit]');
    await save('封面用退潮后的那张。\n给海平线留出空间。');
    assert.equal(await js('q(".note-body").textContent'),'封面用退潮后的那张。\n给海平线留出空间。');
    await js("q('#toast').classList.remove('visible')");
    await capture('phone');
    await click('[data-book=more]');await click('[data-context-command=note-export]');
    assert.equal(await js('q(".notebook-dialog pre").textContent.includes("暖白")'),false);
    await js(`window.files=[];const orig=window.ToZAndroid.call;window.ToZAndroid.call=(op,args)=>{if(op==='export')files.push(JSON.parse(args));return orig(op,args)};void 0;`);
    await click('.notebook-dialog .primary');
    await click('[data-book=export]');
    await js(`q('.notebook-dialog select').value='md';q('.notebook-dialog select').onchange()`);
    await capture('export');
    await click('.notebook-dialog .primary');
    const files=await js('files');
    assert.equal(files.length,2);assert.match(files[0][0],/\.txt$/);assert.match(files[1][0],/\.md$/);
    assert.equal(files[0][2],'text/plain');assert.equal(files[1][2],'text/markdown');
    assert.equal(await js('window.tozCanExport(files[0][3])'),true);
    assert.doesNotMatch(files[0][1],/暖白/);assert.match(files[1][1],/暖白/);
    await click('[data-book=more]');await click('[data-context-command=note-delete]');
    assert.equal(await js('document.querySelectorAll("[data-entry]").length'),1);
    assert.equal(await js('window.tozCanExport(files[0][3])'),false);
    await click('[data-book=undo]');
    assert.equal(await js('document.querySelectorAll("[data-entry]").length'),2);
    await js(`tozMobileBack();q('#global-search').value='暖白';q('#global-search').dispatchEvent(new Event('input'));q('.note-hit').click()`);
    assert.ok(await js('document.activeElement.textContent.includes("暖白")'));
    await js(`q('#global-search').value='';q('#global-search').dispatchEvent(new Event('input'));q('#toast').classList.remove('visible')`);
    win.setContentSize(1200,820);await capture('wide');
    await js(`q('#global-search').value='。';q('#global-search').dispatchEvent(new Event('input'));q('.note-hit').click()`);
    await click('[data-book=match]');
    assert.ok(await js('document.activeElement.textContent.includes("暖白")'));
    await js(`q('#global-search').value='';q('#global-search').dispatchEvent(new Event('input'))`);
    await click('[data-page=history]');await capture('history');
    await click('[data-page=summary]');await capture('overview');
    await click('[data-page=notes]');await click('[data-book=add]');
    await js(`q('.note-editor textarea').value='未提交';window.tozMobileBack()`);
    assert.ok(await js('q(".notebook-dialog").open'));
    await click('.notebook-dialog .danger');
    assert.ok(await js('window.toz.read().snapshot.tasks.find(t=>t.notes).notes.length===2'));
    await click('#mobile-settings');await click('[data-settings-tab=data]');
    await click('[data-action=legacy-backup]');
    assert.ok(await js("q('.notebook-dialog p').textContent.includes('不含 2 条笔记')"));
    await click('.notebook-dialog .primary');
    const [name,body,mime,revision]=await js('files.at(-1)');
    assert.match(name,/旧版兼容/);assert.equal(mime,'application/json');
    assert.equal(JSON.parse(body).tasks.some(t=>t.notes),false);
    assert.ok(await js('tozCanExport('+JSON.stringify(revision)+')'));
    assert.deepEqual(errors,[]);
    console.log('Notebook UI passed',dir);
    win.destroy();app.exit(0);
  }catch(error){
    console.error(error,errors,dir);await capture('failure');win.destroy();app.exit(1);
  }
});
