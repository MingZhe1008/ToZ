const assert=require('node:assert/strict');
const {Menu,nativeImage}=require('electron');
const {trayIcon}=require('./mac.cjs');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check,message){
  for(let n=0;n<80;n++){
    if(await check())return;
    await pause(100);
  }
  throw Error(message);
}
module.exports=async function review({mainWindow,widgetWindow,trayMenu,getQuickAdd,getSettings,openSettingsWindow,store}){
  assert.equal(process.platform,'darwin');
  const js=source=>mainWindow.webContents.executeJavaScript(source,true);
  const menu=Menu.getApplicationMenu();
  const item=label=>menu.items.flatMap(i=>i.submenu?.items||[]).find(i=>i.label===label);
  assert.ok(!trayIcon(nativeImage).isEmpty());
  assert.ok(await js("document.documentElement.classList.contains('mac') && getComputedStyle(document.querySelector('.application-menubar')).display==='none'"));
  assert.ok(widgetWindow.isVisibleOnAllWorkspaces());
  item('搜索任务与笔记').click();
  await until(()=>js("document.activeElement.id==='global-search'"),'search focus');
  item('新建待办').click();
  await until(()=>getQuickAdd()?.isVisible(),'quick add');
  await getQuickAdd().webContents.executeJavaScript(`
    const form=document.querySelector('#new-form');
    form.elements.title.value='Mac 隔离待办';
    form.requestSubmit();
  `,true);
  await until(()=>store.snapshot().tasks.some(task=>task.title==='Mac 隔离待办'),'save task');
  assert.ok(trayMenu().items.some(i=>i.label==='Mac 隔离待办'));
  await openSettingsWindow('startup');
  await until(()=>getSettings().webContents.executeJavaScript(`
    document.querySelector('#native-version').textContent.includes('macOS')&&
    !document.querySelector('[data-native-action="desktop-shortcut"]')
  `),'Mac settings');
  return {arch:process.arch,checks:['window chrome','widget spaces','search','quick add','today menu','settings']};
};
