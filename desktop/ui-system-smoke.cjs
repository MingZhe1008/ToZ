const fs=require('node:fs');
const path=require('node:path');
module.exports=async({store,mainWindow,widgetWindow,getSettings,broadcast,outputDirectory})=>{
  const checks=[],layouts=[],errors=[];
  const js=(window,code)=>window.webContents.executeJavaScript(code);
  const check=(pass,label)=>{if(!pass)throw new Error(label);checks.push(label);};
  const wait=async fn=>{for(let i=0;i<100;i++){if(await fn())return;await new Promise(resolve=>setTimeout(resolve,80));}throw new Error('系统界面等待超时');};
  const shot=async(window,name)=>{window.show();await js(window,'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');fs.writeFileSync(path.join(outputDirectory,name),(await window.webContents.capturePage()).toPNG());};
  mainWindow.webContents.on('console-message',d=>{if(d.level==='error')errors.push(d.message);});
  check(await js(mainWindow,`[...document.querySelectorAll('.desktop-titlebar [data-menu]')].map(b=>b.dataset.menu).join(',')==='toz'&&document.querySelectorAll('[data-action=toggle-widget]:not([hidden])').length===1`),'工作台仅保留 ToZ 菜单和一个浮窗开关');
  if(process.platform==='win32')check(await js(mainWindow,`(()=>{
    const logo=document.querySelector('.application-menubar [data-menu=toz]');
    return !logo.innerText.trim() && logo.textContent.trim()==='ToZ' && logo.ariaLabel==='ToZ 菜单' && logo.querySelector('.forma-mark').getBoundingClientRect().width>0;
  })()`),'Z 图标保留可访问的 ToZ 菜单入口');
  await shot(mainWindow,'workspace.png');
  check(await js(mainWindow,`(()=>{
    const handle=document.querySelector('.list-splitter'),list=document.querySelector('.forma-list');
    const start=list.offsetWidth;
    handle.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft'}));
    const changed=list.offsetWidth<start && !!localStorage.formaListRatio;
    handle.dispatchEvent(new MouseEvent('dblclick'));
    return changed && list.offsetWidth===start && !localStorage.formaListRatio;
  })()`),'调整清单与详情宽度后可双击还原');
  const checkMenuResize=async(window,kind,menu)=>check(await js(window,`(()=>{
    const handle=document.querySelector('.${kind}-splitter'),menu=document.querySelector('.${menu}');
    const start=menu.offsetWidth;
    handle.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}));
    const wider=menu.offsetWidth>start;
    handle.dispatchEvent(new MouseEvent('dblclick'));
    return wider && menu.offsetWidth===start;
  })()`),kind+' 菜单可调宽和还原');
  await checkMenuResize(mainWindow,'sidebar','sidebar');
  const sidebar=await js(mainWindow,`(async()=>{
    const toggle=document.querySelector('.sidebar-toggle');
    const panel=document.getElementById(toggle.getAttribute('aria-controls'));
    const list=document.querySelector('.forma-list');
    const workspace=document.querySelector('.app-window');
    const animations=()=>[workspace,panel].flatMap(el=>el.getAnimations());
    const settled=()=>Promise.all(animations().map(a=>a.finished));
    const width=list.offsetWidth;
    const side=panel.offsetWidth;
    toggle.click();
    const closing=animations();
    for(const animation of closing){
      animation.pause();
      animation.currentTime=animation.effect.getTiming().duration/3;
    }
    const edge=panel.getBoundingClientRect().right-workspace.getBoundingClientRect().left;
    const during=list.offsetWidth;
    for(const animation of closing)animation.play();
    await settled();
    const smooth=edge>0&&edge<side&&during>width&&during<list.offsetWidth;
    const collapsed=panel.hidden&&panel.inert&&toggle.ariaExpanded==='false'&&list.offsetWidth>width;
    document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true}));
    const search=document.activeElement.id==='global-search';
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'S',ctrlKey:true,shiftKey:true,bubbles:true}));
    await settled();
    return {smooth,collapsed,search,restored:!panel.hidden&&toggle.ariaExpanded==='true'&&list.offsetWidth===width};
  })()`);
  check(sidebar.smooth,'收起过程中侧栏滑出，列表同步扩展');
  check(sidebar.collapsed&&sidebar.search&&sidebar.restored,'隐藏侧栏扩展列表，Ctrl+K 可搜索，Ctrl+Shift+S 还原');
  await js(mainWindow,`document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'F10',bubbles:true}))`);
  check(await js(mainWindow,`document.activeElement.dataset.menu==='toz'`),'F10 聚焦 ToZ');
  await js(mainWindow,`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}))`);
  check(await js(mainWindow,`!!document.querySelector('[data-context-command="app-settings"]')&&!!document.querySelector('[data-context-command="app-import"]')&&document.querySelector('[data-menu="toz"]').getAttribute('aria-expanded')==='true'`),'ToZ 菜单包含设置、备份和退出的真实入口');
  await shot(mainWindow,'menu-toz.png');
  await js(mainWindow,`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
  check(await js(mainWindow,`document.activeElement.dataset.menu==='toz'&&document.activeElement.ariaExpanded==='false'`),'Escape 收起菜单并还原焦点');
  await js(mainWindow,`document.querySelector('.toolbar-add').click()`);
  check(await js(mainWindow,`document.querySelector('#new-dialog').open`),'添加待办保留直接入口');
  await js(mainWindow,`document.querySelector('#new-dialog [data-close]').click()`);
  for(const dark of [false,true]){
    if(store.snapshot().dark!==dark)await js(mainWindow,`document.querySelectorAll('.forma-tool')[1].click()`);
    await wait(()=>store.snapshot().dark===dark);
  }
  check(true,'工作台直接切换深浅外观');
  const originalZoom=mainWindow.webContents.getZoomFactor();
  mainWindow.webContents.setZoomFactor(2/3);
  await js(mainWindow,`document.querySelector('.sidebar [data-action=settings]').click()`);
  await wait(()=>getSettings()&&!getSettings().webContents.isLoading());
  const settings=getSettings();settings.webContents.on('console-message',d=>{if(d.level==='error')errors.push(d.message);});
  await wait(async()=>await js(settings,`document.querySelector('#settings-dialog').open`));
  check(Math.abs(settings.webContents.getZoomFactor()-2/3)<0.001,'后开设置窗口沿用工作台缩放');
  mainWindow.webContents.setZoomFactor(originalZoom);
  settings.webContents.setZoomFactor(originalZoom);
  await checkMenuResize(settings,'settings','settings-tabs');
  check(await js(mainWindow,`!document.querySelector('#settings-dialog').open`),'主窗口的设置入口打开独立窗口');
  check(await js(settings,`[...document.querySelectorAll('.settings-tabs [role=tab]')].map(tab=>tab.dataset.settingsTab).join(',')==='startup,appearance,keyboard,data,about'&&!!document.querySelector('[data-native-action="import"]')`),'独立设置包含五个分类与真实恢复入口');
  await js(settings,`document.querySelector('#tab-startup').click();document.querySelector('[data-native-action=recover-interaction]').click()`);
  await js(settings,`document.querySelector('#tab-about').click();document.querySelector('#settings-about [data-action=guide]').click()`);
  check(await js(settings,`document.querySelector('#guide-dialog').open&&document.querySelector('#settings-dialog').open`),'关于页打开使用说明');
  await shot(settings,'guide.png');
  await js(settings,`document.querySelector('#guide-dialog [data-close]').click();document.querySelector('#tab-data').click()`);
  await js(settings,`document.querySelector('#settings-data [data-action="trash"]').click()`);
  check(await js(settings,`document.querySelector('#trash-dialog').open&&document.querySelector('#settings-dialog').open`),'设置内打开回收站保留设置窗口');
  await js(settings,`document.querySelector('#trash-dialog [data-close]').click()`);
  check(getSettings()===settings&&!settings.isDestroyed(),'关闭回收站可返回设置');
  for(const dark of [true,false]){
    const state=store.snapshot();state.dark=dark;store.commit(state,state.version);broadcast();
    await wait(async()=>await js(settings,`document.documentElement.dataset.theme==='${dark?'dark':'light'}'`));
    for(const size of [[980,700],[680,480]]){
      settings.setSize(...size);await wait(async()=>await js(settings,`Math.abs(innerWidth-${size[0]})<5`));
      const layout=await js(settings,`(()=>{const d=document.querySelector('#settings-dialog'),body=d.querySelector('.dialog-body'),tabs=d.querySelector('.settings-tabs'),r=d.getBoundingClientRect();body.scrollTop=body.scrollHeight;return{width:innerWidth,height:innerHeight,top:r.top,bottom:r.bottom,noOverflow:document.documentElement.scrollWidth<=innerWidth,bodyScrolls:body.scrollHeight>body.clientHeight,tabsVisible:tabs.getBoundingClientRect().top>=38};})()`);
      layouts.push(layout);check(layout.noOverflow&&layout.top===38&&Math.round(layout.bottom)<=layout.height&&layout.tabsVisible,`${dark?'深':'浅'}色 ${size.join('×')} 设置内容独立滚动、侧栏固定 ${JSON.stringify(layout)}`);
    }
    settings.setSize(980,700);await js(settings,`document.querySelector('#settings-dialog .dialog-body').scrollTop=0`);await shot(settings,`settings-data-${dark?'dark':'light'}.png`);
  }
  const state=store.snapshot();state.dark=true;store.commit(state,state.version);broadcast();
  mainWindow.hide();await js(widgetWindow,`window.toz.command('open-settings',{tab:'appearance'})`);
  check(getSettings()===settings&&!mainWindow.isVisible(),'从浮窗打开设置复用窗口，不唤起主窗口');
  await wait(async()=>await js(settings,`!document.querySelector('#settings-appearance').hidden`));
  check(await js(settings,`document.querySelector('#font-choice').textContent==='默认'&&[...document.querySelector('#text-size').options].map(o=>o.value).join(',')==='small,normal,large'`),'外观提供默认字体和三档文字大小');
  await js(settings,`document.querySelector('#text-size').value='large';document.querySelector('#text-size').dispatchEvent(new Event('change'))`);await wait(()=>store.settings().largeText);
  await wait(async()=>await js(widgetWindow,`document.documentElement.classList.contains('large-text')`));
  check(true,'独立设置的较大文字同步浮窗');
  await js(settings,`document.querySelector('[data-settings-tab="startup"]').click()`);
  check(await js(settings,`!!document.querySelector('[data-preference="closeToTray"]')&&!document.querySelector('#settings-startup').hidden`),'启动与窗口保留真实系统选项');
  settings.close();await wait(()=>!getSettings());check(!mainWindow.isVisible(),'关闭设置只关闭设置窗口');
  await js(widgetWindow,`window.toz.command('open-settings',{tab:'about'})`);await wait(()=>getSettings()&&!getSettings().webContents.isLoading());
  await wait(async()=>await js(getSettings(),`!document.querySelector('#settings-about').hidden`));
  check(getSettings()!==settings,'关闭后可重新创建设置窗口');
  check(errors.length===0,'菜单和独立设置定向流程无控制台错误');
  return{checks,layouts,errors,dataDirectory:store.directory,scope:'menus and standalone settings only; no complete smoke, real installation or startup changes'};
};
