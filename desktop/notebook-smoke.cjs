const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {dialog}=require('electron');
module.exports=async function review({store,mainWindow,widgetWindow,broadcast,outputDirectory,openSettingsWindow,getSettings}){
  const js=code=>mainWindow.webContents.executeJavaScript(code,true);
  const click=selector=>js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const checks=[];
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);};
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const capture=async(name,win=mainWindow)=>{
    win.webContents.invalidate();await pause(350);
    fs.writeFileSync(path.join(outputDirectory,name+'.png'),(await win.webContents.capturePage()).toPNG());
  };
  const original=dialog.showSaveDialog;
  try{
    await js(`window.q=s=>document.querySelector(s);window.make=title=>{
      q('.toolbar-add').click();const f=q('#new-form');f.elements.title.value=title;f.requestSubmit();
    };['取回修好的台灯','整理海岸拍摄底片','给装帧师回信','确定《潮汐》封面'].forEach(window.make)`);
    await click('[data-page=notes]');
    for(const text of ['自然光下看，暖白更接近清晨的海。','封面用退潮后的那张。把书名往上移一点，给海平线留出空间。']){
      await click('.note-add');
      await js(`q('.note-editor textarea').value=${JSON.stringify(text)};q('.note-editor textarea').dispatchEvent(new Event('input'))`);
      store.updateSettings({largeText:false});broadcast();await pause(120);
      check('draft survives broadcast',await js('q(".note-editor textarea").value')===text);
      await click('.note-editor .primary');await pause(50);
    }
    const parent=store.snapshot().tasks.find(t=>t.notes);
    check('isolated SQLite notebook',parent?.notes.length===2&&parent.started===null);
    await js("q('#toast').classList.remove('visible')");
    check('two visible entries',await js("document.querySelectorAll('[data-entry]').length===2"));
    mainWindow.setSize(1198,818);
    await capture('desktop');await capture('widget',widgetWindow);
    const filenames=[];
    dialog.showSaveDialog=async(_owner,options)=>{
      const filePath=path.join(store.directory,options.defaultPath);
      filenames.push(filePath);return {filePath,canceled:false};
    };
    await click('[data-book=more]');await click('[data-context-command=note-export]');
    await click('.notebook-dialog .primary');await pause(180);
    const single=fs.readFileSync(filenames[0],'utf8');
    check('one text file',single.includes('留出空间')&&!single.includes('自然光'));
    await click('[data-book=export]');
    await js(`q('.notebook-dialog select').value='md';q('.notebook-dialog select').onchange()`);
    await click('.notebook-dialog .primary');await pause(180);
    const both=fs.readFileSync(filenames[1],'utf8');
    check('whole markdown file',filenames[1].endsWith('.md')&&both.includes('留出空间')&&both.includes('自然光'));
    await click('[data-action=legacy-backup]');
    check('legacy warning shows omitted count',await js("q('.notebook-dialog p').textContent.includes('不含 2 条笔记')"));
    await click('.notebook-dialog .primary');await pause(180);
    const compat=JSON.parse(fs.readFileSync(filenames[2],'utf8'));
    check('legacy file omits notes only',compat.schema===1&&compat.tasks.length===4&&compat.tasks.every(t=>!t.notes)&&store.snapshot().tasks.some(t=>t.notes?.length===2));
    await click('[data-book=export]');
    dialog.showSaveDialog=async()=>({canceled:true});
    await click('.notebook-dialog .primary');await pause(100);
    check('cancel leaves preview open',await js("q('.notebook-dialog').open"));
    await click('.notebook-dialog .secondary');
    await click('[data-book=more]');await click('[data-context-command=note-delete]');
    await openSettingsWindow('data');
    const settings=getSettings();
    await settings.webContents.executeJavaScript(`document.querySelector('#settings-data [data-action=trash]').click();
      document.querySelector('[data-restore=note]').click()`);
    check('restore from trash',store.snapshot().tasks.find(t=>t.id===parent.id).notes.every(n=>!n.deletedAt));
    settings.close();
    await js("q('#toast').classList.remove('visible')");
    store.updateSettings({largeText:true});
    const light=store.snapshot();store.commit({...light,dark:false},light.version);broadcast();
    mainWindow.setSize(960,600);await capture('compact');
    check('notebook fits minimum size',await js("q('#task-detail').scrollWidth<=q('#task-detail').clientWidth+1"));
    await click('[data-book=add]');
    await js("q('.note-editor textarea').value='这条是草稿'");
    mainWindow.close();await pause(100);
    check('draft blocks close',await js("q('.notebook-dialog').open"));
    await click('.notebook-dialog .danger');
    await click('[data-view=calendar]');await capture('calendar');
    await click('[data-view=gantt]');await capture('gantt');
    return {checks};
  }catch(error){await capture('failure');throw error;}
  finally{dialog.showSaveDialog=original;}
};
