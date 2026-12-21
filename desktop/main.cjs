const {app,BrowserWindow,ipcMain,Tray,Menu,nativeImage,screen,dialog,shell,globalShortcut,safeStorage} = require('electron');
const fs=require('node:fs');
const path=require('node:path');
const {exportNotes}=require('../prototype/note-export.mjs');
const {backupJSON,legacyBackup,readBackup,restoreSummary}=require('../prototype/notes.mjs');
const {openClientStore}=require('./client-store.cjs');
const {openProfileStore}=require('./profile-store.cjs');
const {createStartup}=require('./startup.cjs');
const {resizeWidgetHeight}=require('./widget-size.cjs');
const {widgetMenuTemplate}=require('./widget-menu.cjs');
const {showWidgetMenu}=require('./widget-popup.cjs');
const {createDesktopLayer}=require('./desktop-layer.cjs');
const {cloudPresentation}=require('../prototype/cloud-status.mjs');
const mac=process.platform==='darwin'?require('./mac.cjs'):null;
const APP_ID='com.toz.desktop';
const entryReview=process.argv.includes('--entry-ui-test');
const cloudReview=process.argv.includes('--cloud-ui-test')||entryReview;
const systemReview=process.argv.includes('--ui-system-test');
const pinSettingsReview=process.argv.includes('--pin-settings-test');
const macReview=process.argv.includes('--mac-ui-test');
const notesReview=process.argv.includes('--notebook-test');
const formaReview=process.argv.includes('--forma-test');
const bookReview=process.argv.includes('--book-ui-test');
const uiReview=bookReview||formaReview||macReview||notesReview||process.argv.includes('--ui-v1-test')||systemReview||cloudReview||pinSettingsReview;
const smoke=process.argv.includes('--smoke-test')||uiReview;
const dataArg=process.argv.find(a=>a.startsWith('--toz-data='));
if(uiReview&&(!dataArg||!path.resolve(dataArg.slice(11)).startsWith(path.resolve('.runtime')+path.sep)))throw new Error('界面定向验收必须使用工作目录 .runtime 下的独立数据目录');
if(dataArg)app.setPath('userData',path.resolve(dataArg.slice(11)));
app.setName('ToZ');
// Keep the installed Start menu shortcut from supplying its old icon to source previews.
if(process.platform==='win32'){
  const appId=app.isPackaged?APP_ID:APP_ID+'.development';
  app.setAppUserModelId(appId);
  if(!app.isPackaged && !smoke){
    const args=[process.execPath,path.resolve(__dirname,'..')];
    if(dataArg)args.push('--toz-data='+app.getPath('userData'));
    app.on('browser-window-created',(_,window)=>window.once('ready-to-show',()=>window.setAppDetails({
      appId,appIconPath:path.resolve(__dirname,'../build/icon.ico'),
      relaunchCommand:args.map(arg=>'"'+arg+'"').join(' '),relaunchDisplayName:'ToZ'
    })));
  }
}
let noteEditor=false;
let bookUnsaved=false,bookBroadcast;
const bookWindows=new Set();
function closeBooks(){
  for(const window of bookWindows)if(!window.isDestroyed())window.destroy();
  bookWindows.clear();
}
function enableBookWindows(){
  const page=mainWindow.webContents;
  page.setWindowOpenHandler(({url,frameName})=>{
    if(!workspaceReady||url!=='about:blank'||!/^toz-book-\d+$/.test(frameName))return {action:'deny'};
    return {action:'allow',overrideBrowserWindowOptions:{
      ...windowChrome(store.snapshot().dark,true),icon:iconPath,minWidth:480,minHeight:420,
      autoHideMenuBar:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}
    }};
  });
  page.on('did-create-window',window=>{
    bookWindows.add(window);
    window.on('closed',()=>bookWindows.delete(window));
    window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    window.webContents.on('will-navigate',event=>event.preventDefault());
    followWorkspaceZoom(window);
  });
}
let mainWindow,widgetWindow,quickAddWindow,settingsWindow,entryWindow,tray,store,startup,cloud,quitting=false,widgetIgnore=false,workspaceReady=false;
let desktopLayer;
let restoringCloudSession=false;
const rendererReports=new Map();
const miniSamples=new Set();
const iconPath=path.join(__dirname,'..','build','icon.png');
const smokeResult=process.argv.find(a=>a.startsWith('--smoke-result='))?.slice(15);
const lock=app.requestSingleInstanceLock();
if(!lock){app.quit();}else{
  app.on('second-instance',()=>showMain());
  app.whenReady().then(start).catch(error=>{if(smokeResult)fs.writeFileSync(smokeResult,JSON.stringify({ok:false,error:error.stack}));else dialog.showErrorBox('ToZ 启动失败',error.message);app.exit(1);});
}
function startupState(){return startup.state();}
function showMain(command){if(!workspaceReady){openEntryWindow().catch(error=>dialog.showErrorBox('ToZ',error.message));return;}if(!mainWindow)return;if(mainWindow.isMinimized())mainWindow.restore();mainWindow.show();mainWindow.focus();if(command)mainWindow.webContents.send('toz:ui-command',command);}
function windowChrome(dark,main=false){
  if(mac)return {titleBarStyle:'hidden',trafficLightPosition:{x:15,y:12},...(main?{vibrancy:'sidebar',visualEffectState:'active'}:{})};
  return {titleBarStyle:'hidden',titleBarOverlay:titleBarTheme(dark,main)};
}
function titleBarTheme(dark,main=false){
  const integrated=main&&process.platform==='win32';
  return {color:process.platform==='win32'?'#00000000':dark?'#191a1c':'#f3f4f5',symbolColor:dark?'#f3f3f4':'#191a1c',height:integrated?46:38};
}
function applyTheme(){
  const dark=store.snapshot().dark;
  for(const window of bookWindows)window.setTitleBarOverlay(titleBarTheme(dark,true));
  for(const window of [mainWindow,quickAddWindow,settingsWindow,entryWindow]){
    if(!window||window.isDestroyed())continue;
    window.setBackgroundColor(mac&&window===mainWindow?'#00000000':dark?'#202123':'#ffffff');
    if(!mac)window.setTitleBarOverlay(titleBarTheme(dark,window===mainWindow));
  }
}
function updateTrayStatus(state=cloud?.status()){if(tray&&!tray.isDestroyed())tray.setToolTip('ToZ · '+(state?.user?cloudPresentation(state).save:'离线使用'));}
function broadcast(){applyTheme();const snapshot=store.snapshot(),cloudState=cloud?.status()||{user:null,busy:false,pending:false,error:'',lastSync:null,conflicts:[]};updateTrayStatus(cloudState);for(const w of [mainWindow,widgetWindow,quickAddWindow,settingsWindow])if(w&&!w.isDestroyed()){w.webContents.send('toz:state',snapshot);w.webContents.send('toz:cloud-state',cloudState);}}
// A later file: navigation may start at 100% even when the workspace is zoomed.
function followWorkspaceZoom(window){
  window.webContents.on('did-finish-load',()=>{
    if(!mainWindow || mainWindow.isDestroyed())return;
    const zoom=mainWindow.webContents.getZoomFactor();
    if(window.webContents.getZoomFactor()!==zoom)window.webContents.setZoomFactor(zoom);
  });
}
function secure(window){window.webContents.setWindowOpenHandler(()=>({action:'deny'}));window.webContents.on('will-navigate',(event,url)=>{if(!url.startsWith('file:'))event.preventDefault();});}
async function openEntryWindow(){
  if(entryWindow&&!entryWindow.isDestroyed()){entryWindow.show();entryWindow.focus();return;}
  const dark=store.snapshot().dark,area=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const window=new BrowserWindow({width:Math.min(940,area.width),height:Math.min(680,area.height),minWidth:640,minHeight:540,title:'欢迎使用 ToZ',...windowChrome(dark),backgroundColor:dark?'#202123':'#ffffff',show:false,autoHideMenuBar:true,icon:iconPath,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,additionalArguments:['--toz-entry',...(smoke?['--toz-smoke']:[])]}});
  entryWindow=window;secure(window);
  window.on('closed',()=>{if(entryWindow===window)entryWindow=null;if(!workspaceReady&&!quitting)app.quit();});
  try{await window.loadFile(path.join(__dirname,'..','prototype','entry.html'));if(!window.isDestroyed()){window.show();window.focus();}}catch(error){window.destroy();throw error;}
}
function enterWorkspace(show=true){
  if(workspaceReady)return;
  workspaceReady=true;
  if(!mainWindow){createWindows();if(show)mainWindow.once('ready-to-show',()=>showMain());}
  else if(show){showMain();applyWidget();}
  if(entryWindow){entryWindow.destroy();entryWindow=null;}
  if(!smoke&&!tray){
    tray=new Tray(mac?mac.trayIcon(nativeImage):nativeImage.createFromPath(iconPath).resize({width:32,height:32,quality:'best'}));
    updateTrayStatus();
    if(mac){
      const popup=()=>{if(!workspaceReady)return showMain();tray.popUpContextMenu(trayMenu());};
      tray.on('click',popup);tray.on('right-click',popup);
    }else{tray.on('double-click',()=>showMain());rebuildTray();}
    globalShortcut.register('CommandOrControl+Alt+T',()=>{if(!workspaceReady){showMain();return;}setIgnore(false);store.updateSettings({widgetVisible:true});applyWidget();});
  }
}
async function returnToEntry(){
  workspaceReady=false;desktopLayer?.apply({...store.settings(),widgetVisible:false});for(const window of [mainWindow,widgetWindow,settingsWindow,quickAddWindow])if(window&&!window.isDestroyed())window.hide();
  await openEntryWindow();
}
function fitBounds(bounds,fallback){
  const displays=screen.getAllDisplays();
  if(bounds&&Number.isFinite(bounds.x)&&Number.isFinite(bounds.y)&&displays.some(({workArea:a})=>bounds.x+60>a.x&&bounds.x<a.x+a.width-60&&bounds.y+40>a.y&&bounds.y<a.y+a.height-40)){
    const area=screen.getDisplayMatching(bounds).workArea;
    const width=Math.min(bounds.width||fallback.width,area.width),height=Math.min(bounds.height||fallback.height,area.height);
    return {...fallback,...bounds,width,height,x:Math.max(area.x,Math.min(bounds.x,area.x+area.width-width)),y:Math.max(area.y,Math.min(bounds.y,area.y+area.height-height))};
  }
  return fallback;
}
function createWindows(){
  const primary=screen.getPrimaryDisplay().workArea;
  const common={preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:!smoke,additionalArguments:smoke?['--toz-smoke']:[]};
  mainWindow=new BrowserWindow({...fitBounds(store.meta('mainBounds',null),{width:Math.min(1200,primary.width-24),height:Math.min(820,primary.height-24)}),minWidth:960,minHeight:600,title:'ToZ',...windowChrome(false,true),icon:iconPath,backgroundColor:'#ffffff',show:false,autoHideMenuBar:true,webPreferences:common});
  widgetWindow=new BrowserWindow({...fitBounds(store.meta('widgetBounds',null),{x:primary.x+primary.width-356,y:primary.y+80,width:336,height:550}),minWidth:280,maxWidth:480,minHeight:64,maxHeight:900,frame:false,maximizable:false,transparent:true,backgroundColor:'#00000000',hasShadow:false,show:false,skipTaskbar:true,resizable:true,alwaysOnTop:store.settings().widgetPinned,icon:iconPath,webPreferences:{...common,additionalArguments:[...(common.additionalArguments||[]),'--toz-widget']}});
  secure(mainWindow);secure(widgetWindow);followWorkspaceZoom(widgetWindow);
  if(process.platform==='win32')enableBookWindows();
  if(process.platform==='win32'&&!smoke){
    desktopLayer=createDesktopLayer(widgetWindow,{executable:app.isPackaged?path.join(process.resourcesPath,'native','toz-desktop-layer.exe'):undefined,onError:message=>{console.error(message);if(!quitting)dialog.showErrorBox('桌面浮窗控制失败',message);}});
    widgetWindow.on('closed',()=>{desktopLayer?.dispose();desktopLayer=null;});
    widgetWindow.on('focus',()=>{if(!store.settings().widgetPinned)desktopLayer?.apply({...store.settings(),widgetVisible:workspaceReady&&store.settings().widgetVisible});});
  }
  // Drag regions receive non-client mouse messages instead of DOM dblclick.
  if(mac)widgetWindow.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:false,skipTransformProcessType:true});
  if(process.platform==='win32')widgetWindow.hookWindowMessage(0x00A3,wParam=>{if(wParam.readUInt32LE(0)===2)setImmediate(()=>setWidgetCollapsed(!store.settings().widgetCollapsed));});
  applyTheme();
  mainWindow.loadFile(path.join(__dirname,'..','prototype','index.html'));
  widgetWindow.loadFile(path.join(__dirname,'..','prototype','index.html'));
  mainWindow.webContents.on('did-navigate',()=>{noteEditor=false;bookUnsaved=false;closeBooks();});
  mainWindow.on('close',event=>{if(!quitting){event.preventDefault();if(requestDraftReview())return;if(store.settings().closeToTray)mainWindow.hide();else app.quit();}});
  widgetWindow.on('close',event=>{if(!quitting){event.preventDefault();store.updateSettings({widgetVisible:false});applyWidget();rebuildTray();}});
  let timer;
  const remember=()=>{clearTimeout(timer);timer=setTimeout(()=>{if(!quitting){if(!mainWindow.isMinimized()&&!mainWindow.isMaximized())store.setMeta('mainBounds',mainWindow.getBounds());store.setMeta('widgetBounds',widgetWindow.getBounds());}},350);};
  for(const w of [mainWindow,widgetWindow]){w.on('move',remember);w.on('resize',remember);}
  mainWindow.once('ready-to-show',()=>{if(!smoke&&!((mac?app.getLoginItemSettings().wasOpenedAtLogin:process.argv.includes('--autostart'))&&store.settings().startMinimized))showMain();});
  widgetWindow.once('ready-to-show',()=>{applyWidget();});
  screen.on('display-removed',()=>{for(const w of [mainWindow,widgetWindow]){const bounds=w.getBounds(),fit=fitBounds(bounds,{...bounds,x:screen.getPrimaryDisplay().workArea.x+40,y:screen.getPrimaryDisplay().workArea.y+40});w.setBounds(fit);}});
}
async function openQuickAdd(date,started=false){
  if(!workspaceReady)return openEntryWindow();
  if(quickAddWindow&&!quickAddWindow.isDestroyed()){
    if(quickAddWindow.isMinimized())quickAddWindow.restore();
    quickAddWindow.show();quickAddWindow.focus();return true;
  }
  const anchor=widgetWindow.getBounds(),area=screen.getDisplayMatching(anchor).workArea;
  const width=Math.min(500,area.width),height=Math.min(780,area.height);
  const x=Math.max(area.x,Math.min(anchor.x-width-12,area.x+area.width-width));
  const y=Math.max(area.y,Math.min(anchor.y,area.y+area.height-height));
  const dark=store.snapshot().dark;
  const window=new BrowserWindow({x,y,width,height,minWidth:360,minHeight:420,title:'新建待办 · ToZ',...windowChrome(dark),icon:iconPath,show:false,autoHideMenuBar:true,backgroundColor:dark?'#202123':'#ffffff',alwaysOnTop:store.settings().widgetPinned,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,additionalArguments:[...(smoke?['--toz-smoke']:[]),'--toz-quick-add']}});
  quickAddWindow=window;secure(window);followWorkspaceZoom(window);
  window.on('closed',()=>{if(quickAddWindow===window)quickAddWindow=null;rendererReports.delete('quick-add');});
  try{await window.loadFile(path.join(__dirname,'..','prototype','index.html'),{query:{date:date||'',stage:started?'active':'todo'}});}
  catch(error){if(!window.isDestroyed())window.destroy();throw error;}
  if(!window.isDestroyed()){window.setTitle('新建待办 · ToZ');window.show();window.focus();}
  return true;
}
async function openSettingsWindow(tab='appearance'){
  if(!workspaceReady)return openEntryWindow();
  const selected=['appearance','startup','data','account','about'].includes(tab)?tab:'appearance';
  if(settingsWindow&&!settingsWindow.isDestroyed()){
    const existing=settingsWindow;
    if(existing.webContents.isLoading())await new Promise(resolve=>{existing.webContents.once('did-finish-load',resolve);existing.once('closed',resolve);});
    if(existing.isDestroyed())return false;
    settingsWindow.webContents.send('toz:ui-command',{action:'settings',tab:selected});
    if(settingsWindow.isMinimized())settingsWindow.restore();settingsWindow.show();settingsWindow.focus();return true;
  }
  const area=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const dark=store.snapshot().dark;
  const window=new BrowserWindow({width:Math.min(980,area.width),height:Math.min(700,area.height),minWidth:680,minHeight:480,title:'ToZ 设置',...windowChrome(dark),backgroundColor:dark?'#202123':'#ffffff',icon:iconPath,show:false,autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,additionalArguments:[...(smoke?['--toz-smoke']:[]),'--toz-settings']}});
  settingsWindow=window;secure(window);followWorkspaceZoom(window);
  window.on('closed',()=>{if(settingsWindow===window)settingsWindow=null;rendererReports.delete('settings');});
  try{await window.loadFile(path.join(__dirname,'..','prototype','index.html'),{query:{tab:selected}});}catch(error){if(!window.isDestroyed())window.destroy();throw error;}
  if(!window.isDestroyed()){window.setTitle('ToZ 设置');window.show();window.focus();}return true;
}
function applyWidget(){if(!widgetWindow)return;const settings={...store.settings(),widgetVisible:workspaceReady&&store.settings().widgetVisible};if(!settings.widgetVisible)desktopLayer?.apply(settings);if(!workspaceReady){widgetWindow.hide();return;}widgetWindow.setAlwaysOnTop(settings.widgetPinned);if(!smoke){if(settings.widgetVisible)widgetWindow.showInactive();else widgetWindow.hide();}desktopLayer?.apply(settings);if(settings.widgetCollapsed)resizeWidgetHeight(widgetWindow,68);}
const macActions={
  main:()=>showMain(),widget:toggleWidget,
  command:key=>showMain({action:'mac-menu',key}),
  add:()=>openQuickAdd().catch(error=>dialog.showErrorBox('ToZ',error.message)),
  settings:tab=>openSettingsWindow(tab).catch(error=>dialog.showErrorBox('ToZ',error.message))
};
function rebuildTray(){if(tray&&!mac)tray.setContextMenu(trayMenu());}
function trayMenu(){
  const settings=store.settings(),source=store;
  const select=id=>{
    if(workspaceReady&&source===store)showMain({action:'mac-menu',key:'select',id});
  };
  return Menu.buildFromTemplate([
  ...(mac?mac.todayMenu(store.snapshot().tasks,{...macActions,select}):[]),
  {label:'打开 ToZ',click:()=>showMain()},
  {label:settings.widgetVisible?'隐藏桌面浮窗':'显示桌面浮窗',click:()=>{store.updateSettings({widgetVisible:!settings.widgetVisible});applyWidget();rebuildTray();broadcast();}},
  {label:'窗口始终置顶',type:'checkbox',checked:settings.widgetPinned,click:item=>{store.updateSettings({widgetPinned:item.checked});applyWidget();broadcast();}},
  {label:'解除鼠标穿透',enabled:widgetIgnore,click:()=>setIgnore(false)},
  {type:'separator'},{label:'设置…',click:()=>openSettingsWindow()},{label:'打开数据目录',click:()=>shell.openPath(store.directory)},
  {type:'separator'},{label:'退出 ToZ',click:()=>app.quit()}
]);}
function setIgnore(value){widgetIgnore=value;widgetWindow.setIgnoreMouseEvents(value,{forward:true});rebuildTray();}
function toggleWidget(){if(!workspaceReady){showMain();return false;}const visible=!store.settings().widgetVisible;store.updateSettings({widgetVisible:visible});if(visible)setIgnore(false);applyWidget();if(visible&&store.settings().widgetPinned)widgetWindow.moveTop();rebuildTray();broadcast();return visible;}
function setWidgetCollapsed(value){
  if(value&&widgetWindow.getContentSize()[1]>100)store.setMeta('widgetExpandedHeight',widgetWindow.getContentSize()[1]);
  store.updateSettings({widgetCollapsed:!!value});
  resizeWidgetHeight(widgetWindow,value?68:store.meta('widgetExpandedHeight',550));broadcast();
}
function trusted(event){return [mainWindow,widgetWindow,quickAddWindow,settingsWindow,entryWindow].some(w=>w&&!w.isDestroyed()&&w.webContents===event.sender);}
function editable(){if(!workspaceReady)throw new Error('请先登录账号或选择离线使用');if(cloud?.busyWrite)throw new Error('正在保存同步结果，请稍后重试');}
function checkBookSaved(){
  if(bookUnsaved)throw Error('请先在工作台处理未保存的笔记');
}
function attachBook(profile){
  if(process.platform==='win32')require('./notebook-sync.cjs').attachBook(profile,{
    blocked:()=>bookUnsaved||quitting,
    backupWarning:()=>{if(store===profile)mainWindow?.webContents.send('toz:ui-command',{action:'book-backup-failed'});},
    notify:()=>{if(store===profile)mainWindow?.webContents.send('toz:book-state',profile.profileEpoch);}
  });
}
function switchProfile(id,importLocal){
  checkBookSaved();
  const directory=id?path.join(app.getPath('userData'),'accounts',require('node:crypto').createHash('sha256').update(id).digest('hex')):app.getPath('userData');
  const old=store,next=openProfileStore(old,directory,{importLocal:!!id&&importLocal,restoreSession:restoringCloudSession,attachBook});
  closeBooks();store=next;old.close();
  quickAddWindow?.close();
  for(const w of [mainWindow,widgetWindow,quickAddWindow,settingsWindow])if(w&&!w.isDestroyed())w.webContents.send('toz:profile');
  if(mainWindow)broadcast();
}
function requestDraftReview(){
  if(bookUnsaved){
    showMain({action:'review-book'});
    return true;
  }
  if(!noteEditor||!mainWindow||mainWindow.isDestroyed())return false;
  if(!smoke)showMain();
  mainWindow.webContents.send('toz:ui-command',{action:'review-draft'});
  return true;
}
function handlers(){
  ipcMain.on('toz:notebook',(event,command)=>{
    if(process.platform!=='win32'||!workspaceReady||event.sender!==mainWindow?.webContents||
      event.senderFrame!==event.sender.mainFrame){
      event.returnValue={ok:false,error:'请在当前工作台打开记事本'};
      return;
    }
    if(command?.action==='unsaved'&&command.epoch===store.profileEpoch){
      bookUnsaved=true;
      event.returnValue={ok:true};
      return;
    }
    const result=require('./notebook-store.cjs').notebookCommand(store,command);
    if(command?.epoch===store.profileEpoch){
      if(command.action==='write'){
        bookUnsaved=!result.ok;
        if(!result.ok&&store.book&&command.version!==store.book.revision())result.stale=true;
        if(result.ok&&cloud?.user&&!cloud.running&&!bookBroadcast){
          bookBroadcast=setTimeout(()=>{bookBroadcast=null;if(!quitting)broadcast();},350);
        }
      }
      if(command.action==='read'&&result.ok&&command.discard===true)bookUnsaved=false;
    }
    event.returnValue=result;
  });
  ipcMain.on('toz:note-editor',(event,active)=>{
    if(!trusted(event)||event.sender!==mainWindow?.webContents||active&&cloud?.authBusy){event.returnValue=false;return;}
    noteEditor=!!active;event.returnValue=true;
  });
  ipcMain.on('toz:cloud-status',event=>{event.returnValue=trusted(event)?cloud?.status()||{user:null,busy:false,pending:false,error:'',lastSync:null,conflicts:[]}:null;});
  ipcMain.on('toz:read',event=>{event.returnValue=trusted(event)?{ok:true,profileEpoch:store.profileEpoch,snapshot:store.snapshot(),migrated:store.migrated}:{ok:false,error:'无效窗口'};});
  ipcMain.on('toz:note',(event,command)=>{
    if(store.book||![mainWindow,settingsWindow].some(w=>w&&!w.isDestroyed()&&w.webContents===event.sender)){
      event.returnValue={ok:false,error:'请在工作台操作笔记'};return;
    }
    try{
      editable();
      const snapshot=store.note(command);
      event.returnValue={ok:true,snapshot,backupError:store.backupError};broadcast();
    }catch(error){event.returnValue={ok:false,error:error.message,snapshot:store.snapshot()};}
  });
  ipcMain.on('toz:commit',(event,{snapshot,version})=>{
    try{if(!trusted(event))throw new Error('无效窗口');editable();const saved=store.commit(snapshot,version);event.returnValue={ok:true,snapshot:saved,backupError:store.backupError};broadcast();}catch(error){event.returnValue={ok:false,error:error.message,snapshot:store.snapshot()};}
  });
  const handle=(channel,fn)=>ipcMain.handle(channel,async(event,...args)=>{
    if(!trusted(event))throw new Error('无效窗口');
    if(channel==='toz:command'&&args[0]==='export-notes'&&(store.book||event.sender!==mainWindow?.webContents))throw Error('请从工作台导出笔记');
    return fn(...args);});
  handle('toz:entry',action=>{
    if(!['offline','account'].includes(action))throw new Error('未知启动操作');
    if(cloud?.authBusy)throw new Error('账号操作进行中，请稍后重试');
    if(action==='account'&&!cloud?.user)throw new Error('请先登录账号');
    if(action==='offline'&&cloud?.user)throw new Error('当前已有登录账号，请进入账号工作台');
    setImmediate(()=>enterWorkspace());return {ok:true};
  });
  ipcMain.on('toz:purge',(event,{request,version})=>{
    try{if(!trusted(event))throw new Error('无效窗口');editable();const result=store.purge(request,version);event.returnValue={ok:true,...result};broadcast();}catch(error){event.returnValue={ok:false,error:error.message,snapshot:store.snapshot()};}
  });
  handle('toz:cloud',async(action,arg={})=>{
    if(!cloud)throw new Error('云同步不可用');
    if(!['status','code','login','logout','sync','bind','resolve','avatar','reset-avatar','nickname'].includes(action))throw new Error('未知账号操作');
    const mutation=['login','bind','logout','avatar','reset-avatar','nickname'].includes(action);
    if(mutation&&cloud.authBusy)throw new Error('账号操作进行中，请稍后重试');
    if(['login','logout'].includes(action)&&requestDraftReview())throw Error('请先在工作台处理未保存的笔记，再切换账号');
    if(mutation)cloud.authBusy=true;
    const switching=process.platform==='win32'&&['login','logout'].includes(action);
    if(switching)mainWindow?.webContents.send('toz:book-lock',true);
    try{
    if(action==='status')return cloud.status();
    if(action==='code')return cloud.code(arg.email,arg.purpose);
    if(action==='bind')return await cloud.bind(arg.email,arg.code);
    if(action==='logout'){const result=await cloud.logout(checkBookSaved);if(!smoke||entryReview)await returnToEntry();return result;}
    if(action==='sync')return cloud.sync();
    if(action==='nickname')return await cloud.nickname(arg.nickname);
    const owner=BrowserWindow.getFocusedWindow()||entryWindow||mainWindow;
    if(action==='reset-avatar')return await cloud.avatar(null);
    if(action==='avatar'){
      if(!cloud.user)throw new Error('请先登录账号');
      const userId=cloud.user.id;
      const choice=await dialog.showOpenDialog(owner,{title:'选择账号头像',filters:[{name:'图片',extensions:['png','jpg','jpeg','webp']}],properties:['openFile']});
      if(choice.canceled)return cloud.status();
      if(cloud.user?.id!==userId)throw new Error('账号已变化，请重新选择头像');
      const filename=choice.filePaths[0];if(fs.statSync(filename).size>5*1024*1024)throw new Error('请选择不超过 5 MB 的图片');
      const image=nativeImage.createFromPath(filename);if(image.isEmpty())throw new Error('无法读取这张图片');
      const {width,height}=image.getSize(),side=Math.min(width,height),square=image.crop({x:Math.floor((width-side)/2),y:Math.floor((height-side)/2),width:side,height:side}).resize({width:128,height:128}).toPNG();
      if(square.length>100000)throw new Error('头像处理后过大，请换一张图片');
      return await cloud.avatar('data:image/png;base64,'+square.toString('base64'));
    }
    if(action==='login'){
      let importLocal=false;
      const local=store.snapshot();
      const info=store.book?.summary();
      if(local.tasks.length||local.recurrences.length||info?.count||info?.customized){
        if(!['keep','copy'].includes(arg.localDataChoice)||arg.localVersion!==local.version||arg.bookVersion!==info?.version)return {...cloud.status(),needsLocalChoice:true,bookCount:info?.count,bookVersion:info?.version,localVersion:local.version,taskCount:local.tasks.length,choiceChanged:arg.localDataChoice!==undefined};
        importLocal=arg.localDataChoice==='copy';
      }
      return await cloud.login(arg.email,arg.code,importLocal);
    }
    if(!['local','cloud'].includes(arg.choice))throw new Error('无效冲突选择');
    const confirmedConflict=structuredClone(cloud.conflict);
    const result=await dialog.showMessageBox(owner,{type:'warning',buttons:['取消','确认处理冲突'],defaultId:0,cancelId:0,title:'解决同步冲突',message:arg.choice==='local'?'未单独指定的冲突项保留本机版本？':'未单独指定的冲突项保留云端版本？',detail:(store.book?'':'已单独指定的笔记按各自选择处理。')+'涉及分区、周期或父子关联时，可能需要采用完整版本。替换本机数据前保存安全副本，云端保留最近 30 个旧版本。'});
    if(result.response===1&&!require('node:util').isDeepStrictEqual(confirmedConflict,cloud.conflict))throw new Error('冲突数据已变化，请重新确认');
    return result.response===1?cloud.sync(arg.choice,arg.resolution):cloud.status();
    }finally{
      if(switching)mainWindow?.webContents.send('toz:book-lock',false);
      if(mutation){cloud.authBusy=false;broadcast();if(cloud.user)cloud.sync();}
    }
  });
  handle('toz:settings',()=>({...store.settings(),...startupState(),dataPath:store.directory,version:app.getVersion(),packaged:app.isPackaged,clickThrough:widgetIgnore}));
  handle('toz:configure',patch=>{
    editable();
    if(!patch||typeof patch!=='object')throw new Error('无效设置');
    const {autoLaunch,...rest}=patch;
    if(autoLaunch!==undefined){if(!app.isPackaged&&!smoke)throw new Error('请在安装版中设置开机自启动');startup.set(autoLaunch);}
    if(Object.keys(rest).length)store.updateSettings(rest);
    applyWidget();rebuildTray();broadcast();
    return {...store.settings(),...startupState(),dataPath:store.directory,version:app.getVersion(),packaged:app.isPackaged,clickThrough:widgetIgnore};
  });
  handle('toz:command',async(name,arg)=>{
    const owner=BrowserWindow.getFocusedWindow()||mainWindow;
    switch(name){
      case 'smoke-ready':if(smoke){rendererReports.set(arg.surface,arg);if(arg.surface==='widget'&&arg.collapsed&&arg.miniTask)miniSamples.add(arg.miniTask);}return true;
      case 'open-main':showMain(arg);return true;
      case 'open-quick-add':return openQuickAdd(arg?.date,arg?.started===true);
      case 'open-settings':return openSettingsWindow(arg?.tab);
      case 'close-settings':settingsWindow?.close();return true;
      case 'widget-menu':{
        const settings=store.settings();
        const items=widgetMenuTemplate(settings,widgetIgnore,{
          add:()=>openQuickAdd(),collapse:()=>setWidgetCollapsed(!store.settings().widgetCollapsed),
          pin:checked=>{store.updateSettings({widgetPinned:checked});applyWidget();rebuildTray();broadcast();},
          through:setIgnore,appearance:()=>openSettingsWindow('appearance'),
          settings:()=>openSettingsWindow('startup'),main:()=>showMain()
        });
        await showWidgetMenu(widgetWindow,items,store.snapshot().dark,settings);
        return true;
      }
      case 'close-quick-add':quickAddWindow?.close();return true;
      case 'toggle-widget':toggleWidget();return true;
      case 'show-widget':store.updateSettings({widgetVisible:true});setIgnore(false);applyWidget();if(store.settings().widgetPinned)widgetWindow.moveTop();rebuildTray();broadcast();return true;
      case 'hide-widget':store.updateSettings({widgetVisible:false});applyWidget();rebuildTray();broadcast();return true;
      case 'click-through':setIgnore(!!arg);return true;
      case 'collapse-widget':setWidgetCollapsed(!!arg);return true;
      case 'quit':app.quit();return true;
      case 'open-data':return shell.openPath(store.directory);
      case 'desktop-shortcut':if(process.platform!=='win32')throw Error('仅 Windows 支持此操作');if(!app.isPackaged)throw new Error('请使用安装版创建快捷方式');return shell.writeShortcutLink(path.join(app.getPath('desktop'),'ToZ.lnk'),{target:process.execPath,cwd:path.dirname(process.execPath),description:'ToZ 待办与云同步',icon:process.execPath,iconIndex:0,appUserModelId:APP_ID});
      case 'export-notes':{
        if(!mainWindow||arg.profileEpoch!==store.profileEpoch)throw Error('请从当前工作台重新导出');
        const file=exportNotes(store.snapshot(),arg);
        const result=await dialog.showSaveDialog(mainWindow,{title:'导出笔记',defaultPath:file.filename,
          filters:[{name:arg.format==='md'?'Markdown':'纯文本',extensions:[arg.format]}]});
        if(result.canceled)return false;
        if(arg.profileEpoch!==store.profileEpoch||arg.version!==store.snapshot().version)throw Error('数据已变化，请重新预览');
        if(path.extname(result.filePath).toLowerCase()!=='.'+arg.format)throw Error('请保留所选文件扩展名');
        const tmp=result.filePath+'.'+crypto.randomUUID()+'.tmp';
        try{fs.writeFileSync(tmp,file.text,{flag:'wx'});fs.renameSync(tmp,result.filePath);}
        finally{fs.rmSync(tmp,{force:true});}
        return true;
      }
      case 'export-legacy':{
        const source=store;
        const data=legacyBackup(source.snapshot(),arg,source.profileEpoch);
        const choice=await dialog.showSaveDialog(owner,{title:'导出旧版兼容副本（不含笔记）',
          defaultPath:`ToZ-旧版兼容-不含笔记-${new Date().toLocaleDateString('sv-SE')}.json`,filters:[{name:'ToZ JSON',extensions:['json']}]});
        if(choice.canceled)return false;
        if(source!==store||source.snapshot().version!==arg.version)throw Error('数据已变化，请重新确认旧版导出');
        const tmp=choice.filePath+'.'+crypto.randomUUID()+'.tmp';
        try{fs.writeFileSync(tmp,data,{flag:'wx'});fs.renameSync(tmp,choice.filePath);}
        finally{fs.rmSync(tmp,{force:true});}
        return true;
      }
      case 'export':{
        const source=store,version=source.snapshot().version,bookVersion=source.book?.revision();
        const choice=await dialog.showSaveDialog(owner,{title:arg?.taskId?'导出任务备份':'导出完整备份',defaultPath:`ToZ-备份-${new Date().toLocaleDateString('sv-SE')}.json`,filters:[{name:'ToZ 备份',extensions:['json']}]});
        if(choice.canceled)return false;
        const snapshot=store.snapshot();
        if(store!==source||snapshot.version!==version||bookVersion!==store.book?.revision())throw Error('数据已变化，请重新导出');
        if(arg?.taskId){snapshot.tasks=snapshot.tasks.filter(t=>t.id===arg.taskId);snapshot.preferences.taskOrder=snapshot.tasks.map(t=>t.id);snapshot.recurrences=snapshot.recurrences.filter(s=>snapshot.tasks.some(t=>t.repeatId===s.id)).map(s=>({...s,active:false}));}
        else if(store.book){checkBookSaved();snapshot.notebook=store.book.document();}
        const tmp=choice.filePath+'.'+crypto.randomUUID()+'.tmp';
        try{
          fs.writeFileSync(tmp,backupJSON({...snapshot,settings:store.settings(),exportedAt:new Date().toISOString()}),{flag:'wx'});
          fs.renameSync(tmp,choice.filePath);
        }catch{throw Error('无法导出备份，请检查磁盘空间和目录权限');}
        finally{fs.rmSync(tmp,{force:true});}
        return true;
      }
      case 'import':{
        const importStore=store;
        const choice=await dialog.showOpenDialog(owner,{title:'恢复 ToZ / 导入原型数据',filters:[{name:'ToZ 备份',extensions:['json']}],properties:['openFile']});
        if(choice.canceled)return false;
        if(store!==importStore)throw Error('账号已切换，请重新选择备份');
        const filename=choice.filePaths[0],current=store.snapshot(),bookVersion=store.book?.revision();
        if(fs.statSync(filename).size>(store.book?100:50)*1024*1024)throw Error('备份文件过大，请检查备份版本与大小');
        let snapshot;
        try{snapshot=readBackup(fs.readFileSync(filename,'utf8'),!!store.book);}
        catch{throw Error('无法读取此备份，请检查文件内容和备份版本');}
        const {notebook,...tasksOnly}=snapshot;
        try{require('./store.cjs').validateSnapshot(tasksOnly);}
        catch{throw Error('任务备份内容无效，请检查文件版本和数据完整性');}
        if(notebook)store.book.validate(notebook);
        const detail=store.book?(notebook?
          '将替换全部任务和独立记事本，恢复 '+notebook.notes.length+' 条笔记、'+notebook.images.length+' 张图片及对应的文件夹和标签。':
          '将替换任务，保留独立记事本。旧任务笔记会迁入列表中的第一个工作空间。')+'登录后恢复的内容将参与同步。':
          restoreSummary(current.tasks,snapshot.tasks)+'将替换当前任务及全部笔记。';
        const confirm=await dialog.showMessageBox(owner,{type:'question',buttons:['取消','恢复数据'],defaultId:0,cancelId:0,title:'恢复数据',message:'恢复 '+snapshot.tasks.length+' 项任务及其全部历史？',detail:detail+'恢复前会自动保存当前数据的安全副本。本机设置保持不变。'});
        if(confirm.response!==1)return false;
        if(store!==importStore||store.snapshot().version!==current.version||bookVersion!==store.book?.revision())throw Error('数据已变化，请重新确认');
        editable();checkBookSaved();
        try{store.restore(snapshot);}catch{throw Error('无法恢复数据，请检查备份文件、磁盘空间和目录权限');}
        broadcast();return true;
      }
      default:throw new Error('未知操作');
    }
  });
}
async function start(){
  store=openClientStore(app.getPath('userData'));attachBook(store);store.ensureRecurring();
  let cloudTestEnv;
  if(cloudReview){
    const mail=new Map(),service=require('../sync-server/server.cjs').createService({directory:path.join(app.getPath('userData'),'test-server'),pepper:'isolated-cloud-ui-test-secret-000000',sendMail:async(email,code)=>mail.set(email,code)});
    await new Promise(resolve=>service.server.listen(0,'127.0.0.1',resolve));
    cloudTestEnv={mail,service,url:'http://127.0.0.1:'+service.server.address().port};
  }
  restoringCloudSession=true;
  try{
    if(!smoke||cloudReview)cloud=new (require('./cloud.cjs').Cloud)({directory:app.getPath('userData'),getStore:()=>store,switchProfile,url:cloudTestEnv?.url,seal:token=>{if(!safeStorage.isEncryptionAvailable())throw new Error('系统凭据加密不可用');return safeStorage.encryptString(token).toString('base64');},unseal:token=>safeStorage.decryptString(Buffer.from(token,'base64')),notify:()=>{if(mainWindow)broadcast();}});
  }finally{restoringCloudSession=false;}
  const recurrenceTimer=setInterval(()=>{try{if(!cloud?.busyWrite&&store.ensureRecurring())broadcast();}catch(error){console.error('周期排期：'+error.message);}},30000);
  const cloudTimer=setInterval(()=>{if(!quitting)cloud?.sync();},15000);
  app.on('will-quit',()=>clearInterval(cloudTimer));
  app.on('will-quit',()=>clearInterval(recurrenceTimer));
  startup=mac?mac.createMacStartup(app):createStartup(app);
  Menu.setApplicationMenu(mac?Menu.buildFromTemplate(mac.applicationMenu(macActions)):null);
  if(mac)app.on('activate',()=>{if(!quitting)showMain();});
  handlers();
  if((!smoke||entryReview)&&!cloud?.user)await openEntryWindow();else enterWorkspace(false);
  if(cloud?.user)cloud.sync();
  app.on('before-quit',event=>{if(requestDraftReview()){event.preventDefault();return;}quitting=true;desktopLayer?.dispose();});
  app.on('will-quit',()=>{globalShortcut.unregisterAll();store.close();});
  if(cloudReview){
    try{
      const result=entryReview?await require('./entry-ui-smoke.cjs')({getEntry:()=>entryWindow,getMain:()=>mainWindow,getWidget:()=>widgetWindow,getStore:()=>store,returnToEntry,cloud,cloudTestEnv,outputDirectory:path.dirname(smokeResult||'artifacts/entry-ui/result.json')}):await require('./cloud-ui-smoke.cjs')({openSettingsWindow,getSettings:()=>settingsWindow,getMain:()=>mainWindow,getWidget:()=>widgetWindow,getStore:()=>store,cloud,cloudTestEnv,outputDirectory:path.dirname(smokeResult||'artifacts/cloud-ui/result.json')});
      const resultPath=smokeResult||'artifacts/cloud-ui/result.json';fs.mkdirSync(path.dirname(resultPath),{recursive:true});fs.writeFileSync(resultPath,JSON.stringify(result,null,2));
      cloudTestEnv.service.server.closeAllConnections();await new Promise(resolve=>cloudTestEnv.service.server.close(resolve));cloudTestEnv.service.close();app.exit(result.ok?0:1);
    }catch(error){console.error(error);app.exit(1);}return;
  }
  if(uiReview){
    const resultPath=path.resolve(smokeResult||'artifacts/ui-v1/result.json');fs.mkdirSync(path.dirname(resultPath),{recursive:true});
    try{
      await Promise.all([mainWindow,widgetWindow].map(w=>w.webContents.isLoading()?new Promise(resolve=>w.webContents.once('did-finish-load',resolve)):null));
      const result=await require(bookReview?'./independent-book-smoke.cjs':formaReview?'./forma-smoke.cjs':macReview?'./mac-smoke.cjs':notesReview?'./notebook-smoke.cjs':pinSettingsReview?'./pin-settings-smoke.cjs':systemReview?'./ui-system-smoke.cjs':'./ui-v1-smoke.cjs')({store,mainWindow,widgetWindow,trayMenu,getQuickAdd:()=>quickAddWindow,getSettings:()=>settingsWindow,openSettingsWindow,broadcast,outputDirectory:path.dirname(resultPath)});
      fs.writeFileSync(resultPath,JSON.stringify({version:app.getVersion(),ok:true,...result},null,2));app.quit();
    }catch(error){fs.writeFileSync(resultPath,JSON.stringify({version:app.getVersion(),ok:false,error:error.stack},null,2));app.exit(1);}
    return;
  }
  if(smoke){
    const errors=[];for(const w of [mainWindow,widgetWindow]){w.webContents.on('console-message',details=>{if(details.level==='error')errors.push(details.message);});w.webContents.on('render-process-gone',(_,details)=>errors.push(details.reason));}
    await Promise.all([mainWindow.webContents.isLoading()?new Promise(resolve=>mainWindow.webContents.once('did-finish-load',resolve)):null,widgetWindow.webContents.isLoading()?new Promise(resolve=>widgetWindow.webContents.once('did-finish-load',resolve)):null]);
    // This is an app-owned smoke test, with a separate data path and no OS startup changes.
    await new Promise(resolve=>setTimeout(resolve,1000));
    let startupCheck=null;
    if(process.argv.includes('--startup-test')){
      const name='ToZ-QA-'+crypto.randomUUID();
      const probe=createStartup(app,{name,executable:path.join(store.directory,'含 空格 路径','ToZ.exe')});
      try{const enabled=probe.set(true),disabled=probe.set(false);startupCheck={enabled,disabled,ok:enabled.autoLaunch&&enabled.startupEnabled&&!disabled.autoLaunch};}
      catch(error){errors.push('自启动验证：'+error.message);startupCheck={ok:false,error:error.message,plain:app.getLoginItemSettings({path:path.join(store.directory,'含 空格 路径','ToZ.exe'),args:['--autostart']}),quoted:app.getLoginItemSettings({path:'"'+path.join(store.directory,'含 空格 路径','ToZ.exe')+'"',args:['--autostart']})};}
      finally{app.setLoginItemSettings({name,path:path.join(store.directory,'含 空格 路径','ToZ.exe'),args:['--autostart'],openAtLogin:false,enabled:false});const {execFileSync}=require('node:child_process');try{execFileSync(path.join(process.env.SystemRoot,'System32','reg.exe'),['delete','HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run','/v',name,'/f'],{windowsHide:true,stdio:'ignore'});}catch{}}
    }
    const current=store.snapshot(),today=new Date().toLocaleDateString('sv-SE'),initialDark=store.snapshot().dark;
    const endDate=new Date(today+'T12:00:00Z');endDate.setUTCDate(endDate.getUTCDate()+5);const end=endDate.toISOString().slice(0,10);
    if(!current.tasks.some(t=>t.id==='span-smoke-task'))current.tasks.unshift({id:'span-smoke-task',title:'从今天起每天推进，五天后截止',project:'ToZ',note:'验证开始后不会因为截止日尚未来临而移出今日。',planStart:today,plan:end,initialPlan:end,started:today,done:false,completedDate:null,subtasks:[],events:[{id:crypto.randomUUID(),type:'create',date:today,at:new Date().toISOString()}]});
    if(!current.projects.includes('测试自定义分区'))current.projects.push('测试自定义分区');
    const id='desktop-smoke-task',existing=current.tasks.find(t=>t.id===id);
    if(existing){existing.title='验证本地保存与双窗口同步';existing.events.push({id:crypto.randomUUID(),type:'edit',date:today,at:new Date().toISOString()});}
    else current.tasks.unshift({id,title:'验证本地保存与双窗口同步',note:'这是独立测试数据目录中的任务，不会写入正式数据。',project:'ToZ',plan:today,initialPlan:today,started:today,done:false,completedDate:null,subtasks:[{id:'smoke-child',title:'核对子任务展开与勾选',done:false}],events:[{id:crypto.randomUUID(),type:'create',date:today,at:new Date().toISOString()}]});
    if(!current.tasks.some(t=>t.id==='done-smoke-task'))current.tasks.push({id:'done-smoke-task',title:'已完成：核对今日任务与计划日期',note:'验证完成状态仍清晰可读。',project:'ToZ',plan:today,initialPlan:today,started:today,done:true,completedDate:today,subtasks:[],events:[{id:crypto.randomUUID(),type:'create',date:today,at:new Date().toISOString()},{id:crypto.randomUUID(),type:'complete',date:today,at:new Date().toISOString()}]});
    const {createSeries,materializeSeries}=require('../prototype/recurrence.mjs');
    if(!current.recurrences.some(s=>s.title==='每周检查进度（周期验证）')){
      const series=createSeries({title:'每周检查进度（周期验证）',note:'每期独立保存。',project:'ToZ',planStart:today,plan:today},{unit:'week',interval:1,weekdays:[(new Date(today+'T00:00:00Z').getUTCDay()+6)%7]},end);
      current.recurrences.push(series);current.tasks.push(...materializeSeries([series],current.tasks,end,today));
    }
    const {lunarDate}=require('../prototype/lunar.mjs'),lunarToday=lunarDate(today);
    if(!current.recurrences.some(s=>s.title==='农历年度安排（周期验证）')){
      const series=createSeries({title:'农历年度安排（周期验证）',note:'离线农历换算。',project:'ToZ',planStart:today,plan:today},{unit:'year',interval:1,calendar:'lunar',lunar:{month:Math.abs(lunarToday.month),day:lunarToday.day,leap:'both'}});
      current.recurrences.push(series);current.tasks.push(...materializeSeries([series],current.tasks,end,today));
    }
    current.preferences.projectColors.ToZ='#30b0c7';current.preferences.widgetProject='ToZ';current.preferences.menuOrder=['today','gantt','calendar','upcoming','all','done','delayed'];
    current.tasks.find(t=>t.id===id).top=true;current.preferences.taskOrder=[id,...current.tasks.map(t=>t.id).filter(key=>key!==id)];
    const saved=store.commit(current,current.version);broadcast();
    await new Promise(resolve=>setTimeout(resolve,600));
    const synchronized=['main','widget'].every(surface=>rendererReports.get(surface)?.version===saved.version&&rendererReports.get(surface)?.tasks===saved.tasks.length);
    if(!synchronized)errors.push('双窗口未确认数据库更新');
    const recurringSynced=['main','widget'].every(surface=>rendererReports.get(surface)?.recurringSeries===saved.recurrences.length&&rendererReports.get(surface)?.recurringTasks===saved.tasks.filter(t=>t.repeatId&&!t.cancelled).length);
    if(!recurringSynced)errors.push('周期规则或实例未在双窗口同步');
    const widgetSubtasksReady=rendererReports.get('widget')?.widgetSubtaskToggles>=1&&rendererReports.get('widget')?.widgetOpenSubtasks===0;
    if(!widgetSubtasksReady)errors.push('浮窗缺少子任务入口或默认状态未收起');
    const spanTaskVisible=['main','widget'].every(surface=>rendererReports.get(surface)?.todayTaskIDs?.includes('span-smoke-task'));
    if(!spanTaskVisible)errors.push('已开始的未来截止任务未进入今日');
    const projectPreferencesSynced=['main','widget'].every(surface=>{const r=rendererReports.get(surface);return r?.widgetProject==='ToZ'&&r?.projectColors?.ToZ==='#30b0c7'&&r?.menuOrder?.join(',')===saved.preferences.menuOrder.join(',');});
    const taskPinSynced=['main','widget'].every(surface=>rendererReports.get(surface)?.topTaskIDs?.[0]===id);
    if(!projectPreferencesSynced||!taskPinSynced)errors.push('分区设置、顺序或任务置顶未同步');
    mainWindow.webContents.send('toz:ui-command',{action:'calendar'});await new Promise(resolve=>setTimeout(resolve,300));
    const lunarAndCalendar=await mainWindow.webContents.executeJavaScript(`(() => ({lunar:document.querySelectorAll('.calendar-lunar').length,spanning:[...document.querySelectorAll('.calendar-span')].some(e=>{const s=getComputedStyle(e);return Number(s.gridColumnEnd)-Number(s.gridColumnStart)>1;})}))()`);
    const lunarReady=lunarAndCalendar.lunar>=28&&['main','widget'].every(surface=>rendererReports.get(surface)?.lunarSeries>=1),calendarSpans=lunarAndCalendar.spanning;
    if(!lunarReady||!calendarSpans)errors.push('农历日期或日历跨日时间条缺失');
    const calendarImage=await mainWindow.webContents.capturePage();mainWindow.webContents.send('toz:ui-command',{action:'today'});await new Promise(resolve=>setTimeout(resolve,250));
    const originalSize=mainWindow.getSize(),sidebarLayouts=[];
    for(const [width,height] of [[1200,820],[1100,700],[1200,960]]){
      mainWindow.setSize(width,height);await new Promise(resolve=>setTimeout(resolve,150));
      sidebarLayouts.push(await mainWindow.webContents.executeJavaScript(`(() => {
        const side=document.querySelector('.sidebar'),sections=document.querySelector('#project-nav'),style=getComputedStyle(sections);
        return {windowHeight:innerHeight,sidebarHeight:side.clientHeight,sidebarScrollHeight:side.scrollHeight,sectionHeight:sections.clientHeight,sectionScrollHeight:sections.scrollHeight,sectionOverflow:style.overflowY,sectionMaxHeight:style.maxHeight,heading:sections.querySelector('.eyebrow').textContent,decoration:getComputedStyle(document.querySelector('.quiet-note')).display,widgetAll:document.querySelector('#widget-project option').textContent};
      })()`));
    }
    mainWindow.setSize(...originalSize);await new Promise(resolve=>setTimeout(resolve,150));
    const sidebarSectionsFit=sidebarLayouts.every(r=>r.sectionOverflow==='visible'&&r.sectionMaxHeight==='none'&&r.sectionHeight>=r.sectionScrollHeight-1&&r.heading==='分区'&&r.widgetAll==='全部分区')&&sidebarLayouts[0].sidebarScrollHeight<=sidebarLayouts[0].sidebarHeight+1;
    if(!sidebarSectionsFit)errors.push('分区被内部滚动框裁切，或普通窗口未充分利用空间');
    const {editSubtask,deleteSubtask,restoreSubtask,deleteTask,restoreTask,deleteProject,restoreProject,moveTask}=require('../prototype/lifecycle.mjs');
    let lifecycleSnapshot=store.snapshot();editSubtask(lifecycleSnapshot.tasks.find(t=>t.id===id),'smoke-child','核对子任务右键改名与恢复');store.commit(lifecycleSnapshot,lifecycleSnapshot.version);broadcast();await new Promise(resolve=>setTimeout(resolve,200));
    const subtaskRenameSynced=['main','widget'].every(surface=>rendererReports.get(surface)?.smokeChildTitles?.includes('核对子任务右键改名与恢复'));
    lifecycleSnapshot=store.snapshot();deleteSubtask(lifecycleSnapshot.tasks.find(t=>t.id===id),'smoke-child');deleteTask(lifecycleSnapshot.tasks.find(t=>t.id==='span-smoke-task'));deleteProject(lifecycleSnapshot,'测试自定义分区',{mode:'move',target:'个人'});store.commit(lifecycleSnapshot,lifecycleSnapshot.version);broadcast();await new Promise(resolve=>setTimeout(resolve,200));
    const deletionSynced=['main','widget'].every(surface=>{const r=rendererReports.get(surface);return r?.deletedTasks===1&&!r?.smokeChildTitles?.length&&!r?.widgetTaskIDs?.includes('span-smoke-task')&&!r?.activeProjects?.includes('测试自定义分区');});
    lifecycleSnapshot=store.snapshot();restoreSubtask(lifecycleSnapshot.tasks.find(t=>t.id===id),'smoke-child');restoreTask(lifecycleSnapshot,'span-smoke-task');restoreProject(lifecycleSnapshot,'测试自定义分区');store.commit(lifecycleSnapshot,lifecycleSnapshot.version);broadcast();await new Promise(resolve=>setTimeout(resolve,200));
    const recoverySynced=['main','widget'].every(surface=>{const r=rendererReports.get(surface);return r?.deletedTasks===0&&r?.smokeChildTitles?.includes('核对子任务右键改名与恢复')&&r?.widgetTaskIDs?.includes('span-smoke-task')&&r?.activeProjects?.includes('测试自定义分区');});
    if(!subtaskRenameSynced||!deletionSynced||!recoverySynced)errors.push('编辑、删除或恢复未同步到双窗口');
    const moveSnapshot=store.snapshot(),originalProject=moveSnapshot.tasks.find(t=>t.id===id).project,targetProject=originalProject==='个人'?'生活':'个人';
    const contextMenuMain=await require('./context-menu-smoke.cjs')(mainWindow.webContents,'main',id);
    const contextMenuWidget=await require('./context-menu-smoke.cjs')(widgetWindow.webContents,'widget',id,true);
    const contextWidgetImage=await widgetWindow.webContents.capturePage();
    await widgetWindow.webContents.executeJavaScript(`document.querySelector('.context-submenu [aria-label=${JSON.stringify(targetProject)}]').click()`);
    await new Promise(resolve=>setTimeout(resolve,250));
    const taskMoveSynced=store.snapshot().tasks.find(t=>t.id===id).project===targetProject&&['main','widget'].every(surface=>rendererReports.get(surface)?.smokeTaskProject===targetProject);
    const taskMoveFeedback=await widgetWindow.webContents.executeJavaScript(`({status:document.querySelector('#save-status').textContent,toast:document.querySelector('#toast')?.textContent})`);
    if(!taskMoveSynced)errors.push('任务切换分区未同步到双窗口：'+JSON.stringify(taskMoveFeedback));
    const returnSnapshot=store.snapshot();moveTask(returnSnapshot,id,originalProject);store.commit(returnSnapshot,returnSnapshot.version);broadcast();await new Promise(resolve=>setTimeout(resolve,200));
    mainWindow.webContents.send('toz:ui-command',{action:'new'});await new Promise(resolve=>setTimeout(resolve,150));
    const datePickerNew=await require('./date-picker-smoke.cjs')(mainWindow.webContents,'new-form');
    mainWindow.webContents.send('toz:ui-command',{action:'reschedule',id});await new Promise(resolve=>setTimeout(resolve,150));
    const datePickerReschedule=await require('./date-picker-smoke.cjs')(mainWindow.webContents,'reschedule-form');
    const mainImage=await mainWindow.webContents.capturePage();const widgetImage=await widgetWindow.webContents.capturePage();
    const readControlColors=()=>mainWindow.webContents.executeJavaScript(`(() => {
      const colors={};
      for(const selector of ['.nav-item.active','.task-row.selected','.button.primary','.native-switch input:checked+span','.widget-tools .is-pinned']){
        const el=document.querySelector(selector);if(!el)continue;
        const style=getComputedStyle(el);colors[selector]={background:style.backgroundColor,image:style.backgroundImage};
      }
      return {theme:document.documentElement.dataset.theme,selectAppearance:getComputedStyle(document.querySelector('select')).appearance,colors};
    })()`);
    const darkControls=await readControlColors();
    const readVisualState=()=>mainWindow.webContents.executeJavaScript(`(() => {
      const form=document.querySelector('#reschedule-form'),dates=[...form.querySelectorAll('.date-trigger')].map(el=>el.getBoundingClientRect());
      const note=form.querySelector('.immutable-note').getBoundingClientRect(),grid=form.querySelector('.form-grid').getBoundingClientRect(),shortcuts=form.querySelector('.date-shortcuts').getBoundingClientRect();
      const color=selector=>getComputedStyle(document.querySelector(selector)).color;
      return {theme:document.documentElement.dataset.theme,title:color('.task-row.completed .task-title'),meta:color('.task-row.completed .task-meta'),background:getComputedStyle(document.querySelector('.app-window')).backgroundColor,check:color('.task-row.completed .check-button.done'),checkBackground:getComputedStyle(document.querySelector('.task-row.completed .check-button.done')).backgroundColor,noteGap:grid.top-note.bottom,presetGap:shortcuts.top-Math.max(...dates.map(r=>r.bottom)),dateColumns:dates.map(r=>({top:r.top,bottom:r.bottom,left:r.left,right:r.right})),overflow:form.scrollWidth>form.clientWidth};
    })()`);
    mainWindow.webContents.send('toz:ui-command',{action:'reschedule',id});
    await new Promise(resolve=>setTimeout(resolve,250));
    const darkRescheduleImage=await mainWindow.webContents.capturePage(),darkVisual=await readVisualState();
    mainWindow.webContents.send('toz:ui-command',{action:'gantt'});
    await new Promise(resolve=>setTimeout(resolve,350));
    const ganttImage=await mainWindow.webContents.capturePage(),ganttReport=rendererReports.get('main');
    const ganttReady=ganttReport?.view==='gantt'&&ganttReport?.ganttTasks===saved.tasks.length&&ganttReport?.ganttBars>=2;
    if(!ganttReady)errors.push('甘特图任务或时间条未正确显示');
    await openSettingsWindow();
    await new Promise(resolve=>setTimeout(resolve,400));
    const settingsImage=await settingsWindow.webContents.capturePage();
    settingsWindow.close();
    const themed=store.snapshot();themed.dark=true;store.commit(themed,themed.version);broadcast();await new Promise(resolve=>setTimeout(resolve,400));
    const darkImage=await mainWindow.webContents.capturePage(),darkWidgetImage=await widgetWindow.webContents.capturePage();
    const themeSynced=['main','widget'].every(surface=>rendererReports.get(surface)?.dark===true&&rendererReports.get(surface)?.projects.includes('测试自定义分区'));
    if(!themeSynced)errors.push('深色模式或自定义分区未同步');
    const light=store.snapshot();light.dark=false;store.commit(light,light.version);broadcast();
    await new Promise(resolve=>setTimeout(resolve,400));
    const lightImage=await mainWindow.webContents.capturePage(),lightWidgetImage=await widgetWindow.webContents.capturePage(),lightControls=await readControlColors();
    mainWindow.webContents.send('toz:ui-command',{action:'gantt'});
    mainWindow.webContents.send('toz:ui-command',{action:'reschedule',id});
    await new Promise(resolve=>setTimeout(resolve,250));
    const lightRescheduleImage=await mainWindow.webContents.capturePage(),lightVisual=await readVisualState();
    const luminance=color=>{const rgb=color.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;};
    const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
    const visualChecks=[darkVisual,lightVisual].map(state=>({...state,titleContrast:contrast(state.title,state.background),metaContrast:contrast(state.meta,state.background),checkContrast:contrast(state.check,state.checkBackground)}));
    const completionContrast=visualChecks.every(state=>state.titleContrast>=4.5&&state.metaContrast>=4.5&&state.checkContrast>=4.5);
    const rescheduleLayout=visualChecks.every(state=>state.noteGap>=16&&state.presetGap>=8&&!state.overflow);
    if(!completionContrast)errors.push('已完成任务文字或完成勾对比度不足');
    if(!rescheduleLayout)errors.push('调整计划日期字段与快捷按钮间距不足');
    const neutralControls=[darkControls,lightControls].every(theme=>Object.values(theme.colors).every(style=>{
      const rgb=style.background.match(/[\d.]+/g)?.slice(0,3).map(Number);
      return rgb&&Math.max(...rgb)-Math.min(...rgb)<=12&&style.image==='none';
    }));
    if(!neutralControls)errors.push('交互控件仍包含彩色选择背景');
    const firstToggle=toggleWidget(),secondToggle=toggleWidget();
    const visibilityToggle=firstToggle===false&&secondToggle===true&&widgetWindow.isVisible();
    if(!visibilityToggle)errors.push('悬浮框显示开关未生效');
    const dark=store.snapshot();dark.dark=true;store.commit(dark,dark.version);broadcast();
    const widgetWidth=widgetWindow.getContentSize()[0];
    setWidgetCollapsed(true);widgetWindow.showInactive();await new Promise(resolve=>setTimeout(resolve,250));
    const beforeMini=rendererReports.get('widget')?.miniTask;
    await new Promise(resolve=>setTimeout(resolve,4300));
    const afterMini=rendererReports.get('widget')?.miniTask,miniRotates=miniSamples.size>1;
    if(!miniRotates)errors.push('缩略浮窗未轮播今日任务');
    const collapsedImage=await widgetWindow.webContents.capturePage();
    const nativeDoubleClickHook=widgetWindow.isWindowMessageHooked(0x00A3);
    setWidgetCollapsed(false);widgetWindow.hide();
    for(let i=0;i<3;i++){setWidgetCollapsed(true);setWidgetCollapsed(false);}
    const widgetWidthStable=widgetWindow.getContentSize()[0]===widgetWidth;
    if(!widgetWidthStable)errors.push('重复展开收缩后浮窗宽度发生变化');
    const quickAddCheck=await require('./quick-add-smoke.cjs')({store,mainWindow,widgetWindow,getQuickAdd:()=>quickAddWindow,broadcast,outputDirectory:smokeResult?path.dirname(smokeResult):null});
    const upcomingCheck=await require('./upcoming-smoke.cjs')({store,mainWindow,broadcast,outputDirectory:smokeResult?path.dirname(smokeResult):null});
    const ganttRecurringCheck=await require('./gantt-recurring-smoke.cjs')({store,mainWindow,broadcast,outputDirectory:smokeResult?path.dirname(smokeResult):null});
    const taskListCheck=await require('./task-list-smoke.cjs')({store,mainWindow,broadcast,outputDirectory:smokeResult?path.dirname(smokeResult):null});
    const subtaskPlanningCheck=await require('./subtask-planning-smoke.cjs')({store,mainWindow,widgetWindow,broadcast,outputDirectory:smokeResult?path.dirname(smokeResult):null});
    const trashCheck=await require('./trash-smoke.cjs')({store,mainWindow,widgetWindow,broadcast,rendererReports,outputDirectory:smokeResult?path.dirname(smokeResult):null});
    if(smokeResult){fs.mkdirSync(path.dirname(smokeResult),{recursive:true});fs.writeFileSync(path.join(path.dirname(smokeResult),'client.png'),mainImage.toPNG());fs.writeFileSync(path.join(path.dirname(smokeResult),'widget.png'),widgetImage.toPNG());fs.writeFileSync(path.join(path.dirname(smokeResult),'settings.png'),settingsImage.toPNG());fs.writeFileSync(smokeResult,JSON.stringify({ok:errors.length===0,errors,version:app.getVersion(),electron:process.versions.electron,node:process.versions.node,sqlite:!!store.db,synchronized,reports:[...rendererReports.values()],windows:[{name:'main',size:mainWindow.getSize()},{name:'widget',frameless:true,transparent:true,size:widgetWindow.getSize()}],tasks:store.snapshot().tasks.length},null,2));}
    if(smokeResult){const report=JSON.parse(fs.readFileSync(smokeResult));Object.assign(report,{subtaskRenameSynced,deletionSynced,recoverySynced,sidebarSectionsFit,sidebarLayouts,projectPreferencesSynced,taskPinSynced,lunarReady,calendarSpans,startupCheck,themeSynced,initialDark,spanTaskVisible,visibilityToggle,miniRotates,beforeMini,afterMini,nativeDoubleClickHook,widgetWidthStable,ganttReady,recurringSynced,widgetSubtasksReady,neutralControls,darkControls,lightControls});fs.writeFileSync(path.join(path.dirname(smokeResult),'calendar.png'),calendarImage.toPNG());fs.writeFileSync(path.join(path.dirname(smokeResult),'gantt.png'),ganttImage.toPNG());fs.writeFileSync(path.join(path.dirname(smokeResult),'collapsed-widget.png'),collapsedImage.toPNG());fs.writeFileSync(path.join(path.dirname(smokeResult),'dark.png'),darkImage.toPNG());fs.writeFileSync(path.join(path.dirname(smokeResult),'dark-widget.png'),darkWidgetImage.toPNG());fs.writeFileSync(path.join(path.dirname(smokeResult),'light.png'),lightImage.toPNG());fs.writeFileSync(path.join(path.dirname(smokeResult),'light-widget.png'),lightWidgetImage.toPNG());fs.writeFileSync(smokeResult,JSON.stringify(report,null,2));}
    if(smokeResult){const report=JSON.parse(fs.readFileSync(smokeResult));Object.assign(report,{subtaskPlanningCheck,taskListCheck,ganttRecurringCheck,upcomingCheck,quickAddCheck,trashCheck,completionContrast,rescheduleLayout,visualChecks,taskMoveSynced,contextMenuMain,contextMenuWidget,datePickerNew,datePickerReschedule});fs.writeFileSync(path.join(path.dirname(smokeResult),'context-widget.png'),contextWidgetImage.toPNG());fs.writeFileSync(path.join(path.dirname(smokeResult),'reschedule-dark.png'),darkRescheduleImage.toPNG());fs.writeFileSync(path.join(path.dirname(smokeResult),'reschedule-light.png'),lightRescheduleImage.toPNG());fs.writeFileSync(smokeResult,JSON.stringify(report,null,2));}
    app.quit();
  }
}
